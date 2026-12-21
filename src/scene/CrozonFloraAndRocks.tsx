import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  LORE_STELES,
  PIERS,
  SEA_STACKS,
  WORLD_LANDMARKS,
  getTerrainHeight,
  getWaveHeight,
  smoothNoise,
  type SeaStackDef,
} from '../config/crozonWorld';
import { useGameStore } from '../state/gameStore';
import {
  createBdToonMaterial,
  createCrosshatchTexture,
  createGraniteRockTexture,
  createInkOutlineMaterial,
  createMistShaderMaterial,
  createToonGradientTexture,
  createWeatheredWoodTexture,
} from '../engine/shaders/bdMaterials';

// ============================================================================
// DETERMINISTIC PRNG & SPATIAL HELPERS
// ============================================================================

function createRng(seedInit: number): () => number {
  let seed = Math.floor(Math.abs(seedInit * 16807) + 1337) % 2147483647;
  if (seed <= 0) seed += 2147483646;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function distToSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

// Coastal dirt trail waypoints (shared topology with CrozonCove terrain shader)
const TRAIL_POINTS: ReadonlyArray<[number, number]> = [
  [-5.8, 16.8],
  [-9.5, 19.8],
  [-13.5, 21.8],
  [-15.2, 18.0],
  [-17.2, 14.2],
  [-20.4, 11.2],
  [-23.2, 7.8],
];

// Battle stage centers from gameStore.ts (must remain unobstructed for combat & camera)
const BATTLE_STAGE_MENHIR = { x: -23.5, z: 10.5 } as const;
const BATTLE_STAGE_DOLMEN = { x: -10.8, z: 19.2 } as const;
const SHIPWRECK_POS = { x: -4.2, z: 23.8 } as const;
const CALVAIRE_POS = { x: -16.8, z: 20.6 } as const;

function getDistanceToTrail(x: number, z: number): number {
  let minD = 999;
  for (let i = 0; i < TRAIL_POINTS.length - 1; i++) {
    const [ax, az] = TRAIL_POINTS[i];
    const [bx, bz] = TRAIL_POINTS[i + 1];
    const d = distToSegment2D(x, z, ax, az, bx, bz);
    if (d < minD) minD = d;
  }
  const chapelRampDist = distToSegment2D(x, z, 17.4, -13.4, 21.2, -17.8);
  return Math.min(minD, chapelRampDist);
}

function getTerrainSlope(x: number, z: number): number {
  const gx = getTerrainHeight(x + 0.5, z) - getTerrainHeight(x - 0.5, z);
  const gz = getTerrainHeight(x, z + 0.5) - getTerrainHeight(x, z - 0.5);
  return Math.hypot(gx, gz);
}

// ============================================================================
// BUFFER GEOMETRY MERGER (preserves position, normal, uv, color, optional wind attrs)
// ============================================================================

function mergeGeometries(
  geometries: THREE.BufferGeometry[],
  includeWindAttrs = false
): THREE.BufferGeometry {
  const nonIndexed = geometries.map((g) => (g.index ? g.toNonIndexed() : g.clone()));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const windWeights = includeWindAttrs ? new Float32Array(totalVerts) : null;
  const windPhases = includeWindAttrs ? new Float32Array(totalVerts) : null;

  let offset = 0;
  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    const col = g.attributes.color;
    const ww = includeWindAttrs ? g.attributes.aWindWeight : null;
    const wp = includeWindAttrs ? g.attributes.aWindPhase : null;
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const vi = offset + i;
      positions[vi * 3 + 0] = pos.getX(i);
      positions[vi * 3 + 1] = pos.getY(i);
      positions[vi * 3 + 2] = pos.getZ(i);

      normals[vi * 3 + 0] = norm.getX(i);
      normals[vi * 3 + 1] = norm.getY(i);
      normals[vi * 3 + 2] = norm.getZ(i);

      if (uv) {
        uvs[vi * 2 + 0] = uv.getX(i);
        uvs[vi * 2 + 1] = uv.getY(i);
      }

      if (col) {
        colors[vi * 3 + 0] = col.getX(i);
        colors[vi * 3 + 1] = col.getY(i);
        colors[vi * 3 + 2] = col.getZ(i);
      } else {
        colors[vi * 3 + 0] = 1;
        colors[vi * 3 + 1] = 1;
        colors[vi * 3 + 2] = 1;
      }

      if (windWeights) {
        windWeights[vi] = ww ? ww.getX(i) : 0;
      }
      if (windPhases) {
        windPhases[vi] = wp ? wp.getX(i) : 0;
      }
    }

    offset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (windWeights) {
    merged.setAttribute('aWindWeight', new THREE.BufferAttribute(windWeights, 1));
  }
  if (windPhases) {
    merged.setAttribute('aWindPhase', new THREE.BufferAttribute(windPhases, 1));
  }
  return merged;
}

// ============================================================================
// 1. CACHED 512px HAND-PAINTED FRANCO-BELGIAN BOTANICAL & BARK TEXTURES
// ============================================================================

type FloraTexKind =
  | 'gnarledBark'
  | 'pineBoughCard'
  | 'oakCanopyCard'
  | 'moorGrassCard'
  | 'fernFrondCard'
  | 'heatherGorseCard'
  | 'dolmenRune'
  | 'loreSteleGlyph';

const floraTextureCache = new Map<FloraTexKind, THREE.Texture>();

function makeFallbackTex(r: number, g: number, b: number, a = 255): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

function finalizeCanvasTex(
  canvas: HTMLCanvasElement,
  repeatWrap = false
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeatWrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * 512px gnarled medieval Breton oak & coastal pine bark with deep sinuous ink fissures,
 * weathered silver-grey ridges, knotted burls, cross-hatching, and damp moss seams.
 */
function getGnarledBarkTexture(): THREE.Texture {
  const cached = floraTextureCache.get('gnarledBark');
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const fb = makeFallbackTex(64, 54, 44);
    floraTextureCache.set('gnarledBark', fb);
    return fb;
  }

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const rand = createRng(4117);
    ctx.fillStyle = '#3b3127';
    ctx.fillRect(0, 0, size, size);

    // Broad undulating bark plates (tileable vertically & horizontally)
    for (let p = 0; p < 34; p++) {
      const baseX = (p / 34) * size + (rand() - 0.5) * 14;
      const w = 10 + rand() * 18;
      const tone = rand();
      const fill =
        tone < 0.3
          ? '#2e251d'
          : tone < 0.72
          ? '#463b2e'
          : '#564a3b';

      for (const ox of [-size, 0, size]) {
        ctx.fillStyle = fill;
        ctx.beginPath();
        const wobble = (rand() - 0.5) * 26;
        const phase = rand() * Math.PI * 2;
        for (let y = 0; y <= size; y += 16) {
          const sx = baseX + ox + Math.sin((y / size) * Math.PI * 2 + phase) * wobble;
          if (y === 0) ctx.moveTo(sx - w * 0.5, y);
          else ctx.lineTo(sx - w * 0.5, y);
        }
        for (let y = size; y >= 0; y -= 16) {
          const sx = baseX + ox + Math.sin((y / size) * Math.PI * 2 + phase) * wobble;
          ctx.lineTo(sx + w * 0.5, y);
        }
        ctx.closePath();
        ctx.fill();
      }
    }

    // Deep sinuous dark-ink bark fissures + silver-tan highlighted ridge rims
    for (let f = 0; f < 30; f++) {
      const startX = (f / 30) * size + (rand() - 0.5) * 12;
      const amp = 10 + rand() * 20;
      const phase = rand() * Math.PI * 2;
      const pts: Array<[number, number]> = [];
      for (let y = 0; y <= size; y += 16) {
        const sx =
          startX +
          Math.sin((y / size) * Math.PI * 2 + phase) * amp +
          Math.sin((y / size) * Math.PI * 4 - phase) * (amp * 0.35);
        pts.push([sx, y]);
      }

      for (const ox of [-size, 0, size]) {
        // Raised weathered highlight edge
        ctx.strokeStyle = 'rgba(130, 118, 98, 0.34)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        pts.forEach(([px, py], idx) => {
          if (idx === 0) ctx.moveTo(px + ox + 3.2, py);
          else ctx.lineTo(px + ox + 3.2, py);
        });
        ctx.stroke();

        // Deep charcoal dip-pen bark groove
        ctx.strokeStyle = 'rgba(12, 14, 15, 0.85)';
        ctx.lineWidth = 2.6 + rand() * 1.8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        pts.forEach(([px, py], idx) => {
          if (idx === 0) ctx.moveTo(px + ox, py);
          else ctx.lineTo(px + ox, py);
        });
        ctx.stroke();
      }
    }

    // Knotted ancient oak burls
    for (let k = 0; k < 9; k++) {
      const kx = rand() * size;
      const ky = rand() * size;
      const krx = 12 + rand() * 16;
      const kry = 20 + rand() * 26;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          ctx.strokeStyle = 'rgba(14, 16, 16, 0.72)';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.ellipse(kx + ox, ky + oy, krx, kry, (rand() - 0.5) * 0.35, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(26, 20, 16, 0.45)';
          ctx.beginPath();
          ctx.ellipse(kx + ox, ky + oy, krx * 0.55, kry * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Damp olive-green Atlantic bark moss & lichen streaks tucked in crevices
    for (let m = 0; m < 44; m++) {
      const mx = rand() * size;
      const my = rand() * size;
      const rx = 5 + rand() * 12;
      const ry = 16 + rand() * 34;
      ctx.fillStyle =
        rand() > 0.35 ? 'rgba(66, 86, 48, 0.44)' : 'rgba(94, 108, 78, 0.36)';
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          ctx.beginPath();
          ctx.ellipse(mx + ox, my + oy, rx, ry, (rand() - 0.5) * 0.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Fine diagonal pen hatching
    ctx.strokeStyle = 'rgba(12, 15, 16, 0.28)';
    ctx.lineWidth = 1.0;
    for (let i = 0; i < 240; i++) {
      const hx = rand() * size;
      const hy = rand() * size;
      const len = 8 + rand() * 16;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx + len * 0.75, hy + len * 0.55);
      ctx.stroke();
    }
  }

  const tex = finalizeCanvasTex(canvas, true);
  floraTextureCache.set('gnarledBark', tex);
  return tex;
}

/**
 * 512px hand-painted alpha-cutout Breton maritime pine bough fan:
 * gnarled forked twigs radiating into crisp inked needle sprays (#263327 -> #4a5e40).
 */
function getPineBoughCardTexture(): THREE.Texture {
  const cached = floraTextureCache.get('pineBoughCard');
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const fb = makeFallbackTex(46, 62, 46, 255);
    floraTextureCache.set('pineBoughCard', fb);
    return fb;
  }

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const rand = createRng(8291);

    // Helper: paint a dense hand-inked pine needle rosette spray (zero blobby ovals!)
    const drawNeedleFan = (
      cx: number,
      cy: number,
      radius: number,
      baseAngle: number,
      spread: number,
      needleCount: number,
      layerTone: 'dark' | 'mid' | 'lit'
    ) => {
      const inkCol = '#0d1310';
      const baseCol =
        layerTone === 'dark' ? '#1f2b21' : layerTone === 'mid' ? '#2c3d2c' : '#3e5238';
      const tipCol =
        layerTone === 'dark' ? '#2b392b' : layerTone === 'mid' ? '#3d5139' : '#566b49';

      // Solid inked core tuft so mipmapping preserves bold silhouette without holes
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(baseAngle);
      ctx.fillStyle = inkCol;
      ctx.beginPath();
      ctx.moveTo(-radius * 0.14, 0);
      for (let i = 0; i <= 14; i++) {
        const u = i / 14;
        const a = (u - 0.5) * spread;
        const r = radius * (i % 2 === 0 ? 0.84 : 0.62) * (0.85 + Math.sin(u * Math.PI) * 0.25);
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();

      // Layered individual gouache pine needles radiating outward
      ctx.lineCap = 'round';
      for (let i = 0; i < needleCount; i++) {
        const u = (i + rand() * 0.7) / needleCount;
        const a = (u - 0.5) * spread + (rand() - 0.5) * 0.14;
        const len = radius * (0.68 + rand() * 0.44);
        const curve = (rand() - 0.5) * radius * 0.26;
        const ox = (rand() - 0.5) * radius * 0.12;
        const oy = (rand() - 0.5) * radius * 0.12;
        const ex = ox + Math.cos(a) * len;
        const ey = oy + Math.sin(a) * len;
        const mx = (ox + ex) * 0.5 - Math.sin(a) * curve;
        const my = (oy + ey) * 0.5 + Math.cos(a) * curve;

        // Crisp dark ink casing around each needle
        ctx.strokeStyle = inkCol;
        ctx.lineWidth = 6.2;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();

        // Gouache needle body
        const grad = ctx.createLinearGradient(ox, oy, ex, ey);
        grad.addColorStop(0, baseCol);
        grad.addColorStop(1, tipCol);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();
      }
      ctx.restore();
    };

    // Draw gnarled dark woody bough skeleton from bottom-center fanning upward/right
    const drawTwig = (
      x0: number,
      y0: number,
      cx: number,
      cy: number,
      x1: number,
      y1: number,
      width: number
    ) => {
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#0e1112';
      ctx.lineWidth = width + 4.5;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x1, y1);
      ctx.stroke();

      ctx.strokeStyle = '#382d24';
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x1, y1);
      ctx.stroke();
    };

    // Branch clusters (back dark layer first, then twigs, then mid & lit needle clusters)
    const clusters: Array<{ x: number; y: number; r: number; ang: number; spread: number }> = [
      { x: 148, y: 318, r: 86, ang: -2.25, spread: 2.0 },
      { x: 356, y: 312, r: 90, ang: -0.85, spread: 2.0 },
      { x: 118, y: 215, r: 94, ang: -2.05, spread: 2.15 },
      { x: 392, y: 204, r: 96, ang: -1.05, spread: 2.15 },
      { x: 254, y: 266, r: 102, ang: -1.55, spread: 2.3 },
      { x: 186, y: 146, r: 98, ang: -1.85, spread: 2.1 },
      { x: 328, y: 138, r: 96, ang: -1.25, spread: 2.1 },
      { x: 256, y: 102, r: 94, ang: -1.57, spread: 2.25 },
      { x: 84, y: 158, r: 74, ang: -2.35, spread: 1.9 },
      { x: 428, y: 148, r: 76, ang: -0.78, spread: 1.9 },
    ];

    // 1. Deep shadow needle sprays
    for (const c of clusters) {
      drawNeedleFan(c.x, c.y + 10, c.r * 1.04, c.ang, c.spread, 22, 'dark');
    }

    // 2. Woody gnarled twigs connecting sprays
    drawTwig(256, 488, 248, 372, 256, 152, 11);
    drawTwig(252, 392, 192, 344, 126, 224, 7.5);
    drawTwig(256, 378, 326, 336, 392, 206, 7.5);
    drawTwig(254, 294, 174, 240, 108, 166, 5.5);
    drawTwig(256, 282, 336, 228, 416, 156, 5.5);
    drawTwig(255, 222, 212, 178, 184, 146, 5.0);
    drawTwig(255, 214, 298, 174, 330, 138, 5.0);

    // 3. Mid body pine needles
    for (const c of clusters) {
      drawNeedleFan(c.x, c.y, c.r * 0.94, c.ang, c.spread * 0.95, 24, 'mid');
    }

    // 4. Upper wind-lit moss-sage needle highlights
    for (let i = 2; i < clusters.length; i++) {
      const c = clusters[i];
      drawNeedleFan(c.x, c.y - 12, c.r * 0.72, c.ang, c.spread * 0.82, 16, 'lit');
    }

    // 5. Small rustic pine cones near woody forks
    const cones: Array<[number, number, number]> = [
      [216, 316, -0.4],
      [294, 292, 0.5],
      [234, 214, -0.25],
    ];
    for (const [cx, cy, rot] of cones) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.fillStyle = '#3d2c1e';
      ctx.strokeStyle = '#0e1112';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, 9, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  const tex = finalizeCanvasTex(canvas, false);
  floraTextureCache.set('pineBoughCard', tex);
  return tex;
}

/**
 * 512px hand-painted alpha-cutout medieval Breton oak canopy card:
 * ragged wind-tossed lobed oak leaves & gnarled dark twigs straight out of dolmen-combat.jpeg.
 */
function getOakCanopyCardTexture(): THREE.Texture {
  const cached = floraTextureCache.get('oakCanopyCard');
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const fb = makeFallbackTex(52, 64, 42, 255);
    floraTextureCache.set('oakCanopyCard', fb);
    return fb;
  }

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const rand = createRng(6347);

    // Draw a true scalloped-lobe medieval oak leaf with dark dip-pen ink contour & midrib vein
    const drawOakLeaf = (
      x: number,
      y: number,
      len: number,
      wid: number,
      angle: number,
      fillCol: string,
      hiCol: string
    ) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);

      ctx.beginPath();
      ctx.moveTo(0, 0);
      // Left scalloped oak lobes
      ctx.quadraticCurveTo(len * 0.16, -wid * 0.42, len * 0.28, -wid * 0.28);
      ctx.quadraticCurveTo(len * 0.42, -wid * 0.68, len * 0.56, -wid * 0.42);
      ctx.quadraticCurveTo(len * 0.72, -wid * 0.64, len * 0.84, -wid * 0.30);
      ctx.quadraticCurveTo(len * 0.96, -wid * 0.24, len, 0);
      // Right scalloped oak lobes
      ctx.quadraticCurveTo(len * 0.96, wid * 0.24, len * 0.84, wid * 0.30);
      ctx.quadraticCurveTo(len * 0.72, wid * 0.64, len * 0.56, wid * 0.42);
      ctx.quadraticCurveTo(len * 0.42, wid * 0.68, len * 0.28, wid * 0.28);
      ctx.quadraticCurveTo(len * 0.16, wid * 0.42, 0, 0);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, -wid * 0.4, len, wid * 0.4);
      grad.addColorStop(0, fillCol);
      grad.addColorStop(1, hiCol);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.strokeStyle = '#0e130f';
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Center ink midrib & subtle side veins
      ctx.strokeStyle = 'rgba(14, 19, 14, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(len * 0.06, 0);
      ctx.lineTo(len * 0.88, 0);
      ctx.moveTo(len * 0.34, 0);
      ctx.lineTo(len * 0.52, -wid * 0.34);
      ctx.moveTo(len * 0.34, 0);
      ctx.lineTo(len * 0.52, wid * 0.34);
      ctx.moveTo(len * 0.62, 0);
      ctx.lineTo(len * 0.76, -wid * 0.26);
      ctx.moveTo(len * 0.62, 0);
      ctx.lineTo(len * 0.76, wid * 0.26);
      ctx.stroke();

      ctx.restore();
    };

    const drawTwig = (
      pts: Array<[number, number]>,
      width: number
    ) => {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0d1010';
      ctx.lineWidth = width + 4.5;
      ctx.beginPath();
      pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.stroke();

      ctx.strokeStyle = '#392e23';
      ctx.lineWidth = width;
      ctx.beginPath();
      pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.stroke();
    };

    // Rosette centers along gnarled oak branches (irregular organic outline with sky gaps!)
    const rosettes: Array<{ x: number; y: number; count: number; scale: number; biasAng: number }> = [
      { x: 146, y: 312, count: 9, scale: 0.92, biasAng: -2.1 },
      { x: 368, y: 306, count: 9, scale: 0.94, biasAng: -0.9 },
      { x: 96, y: 214, count: 8, scale: 0.88, biasAng: -2.4 },
      { x: 416, y: 204, count: 8, scale: 0.88, biasAng: -0.7 },
      { x: 256, y: 264, count: 11, scale: 1.05, biasAng: -1.55 },
      { x: 176, y: 148, count: 10, scale: 0.98, biasAng: -1.9 },
      { x: 336, y: 144, count: 10, scale: 0.98, biasAng: -1.2 },
      { x: 256, y: 96, count: 10, scale: 0.95, biasAng: -1.57 },
      { x: 196, y: 224, count: 8, scale: 0.92, biasAng: -1.8 },
      { x: 316, y: 218, count: 8, scale: 0.92, biasAng: -1.3 },
    ];

    // 1. Back shadow oak leaves (deep woodland olive-slate)
    for (const ros of rosettes) {
      for (let i = 0; i < ros.count; i++) {
        const a = ros.biasAng + (i / ros.count - 0.5) * Math.PI * 1.85 + (rand() - 0.5) * 0.35;
        const len = (50 + rand() * 34) * ros.scale;
        const wid = len * (0.44 + rand() * 0.14);
        drawOakLeaf(
          ros.x + (rand() - 0.5) * 26,
          ros.y + 8 + (rand() - 0.5) * 20,
          len,
          wid,
          a,
          '#232d1e',
          '#2f3d28'
        );
      }
    }

    // 2. Gnarled crooked oak branchlets weaving through foliage
    drawTwig(
      [
        [256, 488],
        [244, 386],
        [264, 286],
        [250, 188],
        [256, 114],
      ],
      10.5
    );
    drawTwig(
      [
        [248, 392],
        [192, 342],
        [142, 294],
        [98, 218],
      ],
      7.2
    );
    drawTwig(
      [
        [258, 366],
        [324, 326],
        [372, 276],
        [414, 206],
      ],
      7.2
    );
    drawTwig(
      [
        [256, 256],
        [206, 212],
        [174, 152],
      ],
      5.6
    );
    drawTwig(
      [
        [258, 246],
        [308, 202],
        [338, 148],
      ],
      5.6
    );

    // 3. Mid-layer rich Franco-Belgian gouache oak leaves
    for (const ros of rosettes) {
      for (let i = 0; i < ros.count; i++) {
        const a = ros.biasAng + (i / ros.count - 0.5) * Math.PI * 1.7 + (rand() - 0.5) * 0.3;
        const len = (46 + rand() * 30) * ros.scale;
        const wid = len * (0.45 + rand() * 0.14);
        drawOakLeaf(
          ros.x + (rand() - 0.5) * 22,
          ros.y + (rand() - 0.5) * 18,
          len,
          wid,
          a,
          '#303e27',
          '#455636'
        );
      }
    }

    // 4. Upper storm-sky rim-lit oak leaves (muted sage-olive highlights, crisp ink)
    for (let idx = 2; idx < rosettes.length; idx++) {
      const ros = rosettes[idx];
      const count = Math.max(4, Math.floor(ros.count * 0.55));
      for (let i = 0; i < count; i++) {
        const a = ros.biasAng + (i / count - 0.5) * Math.PI * 1.35 + (rand() - 0.5) * 0.25;
        const len = (38 + rand() * 24) * ros.scale;
        const wid = len * 0.48;
        drawOakLeaf(
          ros.x + (rand() - 0.5) * 18,
          ros.y - 10 + (rand() - 0.5) * 14,
          len,
          wid,
          a,
          '#435235',
          '#5d6d47'
        );
      }
    }

    // 5. Subtle trailing mossy lichen wisps hanging from two lower twigs
    ctx.strokeStyle = 'rgba(84, 96, 66, 0.78)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    for (const [mx, my, ml] of [
      [172, 326, 44],
      [344, 314, 38],
      [212, 232, 34],
    ]) {
      for (let s = 0; s < 3; s++) {
        ctx.beginPath();
        ctx.moveTo(mx + s * 5, my);
        ctx.quadraticCurveTo(mx + s * 5 + 6, my + ml * 0.5, mx + s * 5 - 3, my + ml);
        ctx.stroke();
      }
    }
  }

  const tex = finalizeCanvasTex(canvas, false);
  floraTextureCache.set('oakCanopyCard', tex);
  return tex;
}

/**
 * 512px hand-painted alpha-cutout coastal grass & sedge cluster:
 * 16 curved wind-bent damp moorland grass blades with dried sedge seed tips & ink contours.
 */
function getMoorGrassCardTexture(): THREE.Texture {
  const cached = floraTextureCache.get('moorGrassCard');
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const fb = makeFallbackTex(72, 86, 54, 255);
    floraTextureCache.set('moorGrassCard', fb);
    return fb;
  }

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const rand = createRng(2971);

    // 16 overlapping curved damp coastal blades rooted cleanly along bottom edge
    const bladeCount = 16;
    for (let i = 0; i < bladeCount; i++) {
      const u = (i + 0.5) / bladeCount;
      const baseX = 76 + u * 360 + (rand() - 0.5) * 24;
      const baseY = size - 2;
      const height = 220 + rand() * 245;
      const arch = 46 + rand() * 110 + (u - 0.38) * 65; // graceful Atlantic wind bend
      const baseW = 14 + rand() * 11;

      const tipX = clamp(baseX + arch, 26, size - 26);
      const tipY = Math.max(22, baseY - height);
      const midX = baseX + arch * 0.38;
      const midY = baseY - height * 0.58;

      const isShadow = i % 3 === 0;
      const isDrySedge = i % 5 === 2;
      const rootCol = isShadow ? '#222b1b' : '#2e3a23';
      const midCol = isDrySedge ? '#535738' : isShadow ? '#323f28' : '#435234';
      const tipCol = isDrySedge ? '#76744c' : isShadow ? '#475538' : '#63714a';

      ctx.beginPath();
      ctx.moveTo(baseX - baseW * 0.5, baseY);
      ctx.quadraticCurveTo(midX - baseW * 0.34, midY, tipX, tipY);
      ctx.quadraticCurveTo(midX + baseW * 0.34, midY + 4, baseX + baseW * 0.5, baseY);
      ctx.closePath();

      const grad = ctx.createLinearGradient(baseX, baseY, tipX, tipY);
      grad.addColorStop(0, rootCol);
      grad.addColorStop(0.52, midCol);
      grad.addColorStop(1, tipCol);
      ctx.fillStyle = grad;
      ctx.fill();

      // Crisp Franco-Belgian dark ink contour along blade edge
      ctx.strokeStyle = '#0f1510';
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Central highlight rib on taller blades
      if (!isShadow) {
        ctx.strokeStyle = 'rgba(138, 148, 102, 0.36)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(baseX, baseY - 12);
        ctx.quadraticCurveTo(midX, midY, tipX, tipY + 12);
        ctx.stroke();
      }

      // Nodding dried sedge seed plume on select tall blades
      if (isDrySedge && height > 330) {
        ctx.save();
        ctx.translate(tipX, tipY + 10);
        ctx.rotate(Math.atan2(tipY - midY, tipX - midX));
        for (let s = 0; s < 5; s++) {
          ctx.fillStyle = '#7c744c';
          ctx.strokeStyle = '#121610';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.ellipse(-s * 11, (s % 2 === 0 ? -1 : 1) * 5, 9, 4.2, (s % 2 === 0 ? -0.4 : 0.4), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  const tex = finalizeCanvasTex(canvas, false);
  floraTextureCache.set('moorGrassCard', tex);
  return tex;
}

/**
 * 512px hand-painted alpha-cutout arched medieval coastal bracken fern fronds
 * with detailed opposing tapered pinnae & crisp ink veins.
 */
function getFernFrondCardTexture(): THREE.Texture {
  const cached = floraTextureCache.get('fernFrondCard');
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const fb = makeFallbackTex(60, 76, 48, 255);
    floraTextureCache.set('fernFrondCard', fb);
    return fb;
  }

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);

    const drawFrond = (
      x0: number,
      y0: number,
      cx: number,
      cy: number,
      x1: number,
      y1: number,
      maxPinnaLen: number,
      pairs: number,
      darkShade: boolean
    ) => {
      const colDark = darkShade ? '#25311f' : '#32422a';
      const colMid = darkShade ? '#35452c' : '#455737';
      const colLit = darkShade ? '#465839' : '#5f7149';

      // Evaluate point & tangent on quadratic curve
      const evalCurve = (t: number) => {
        const mt = 1 - t;
        const px = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
        const py = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
        const tx = 2 * mt * (cx - x0) + 2 * t * (x1 - cx);
        const ty = 2 * mt * (cy - y0) + 2 * t * (y1 - cy);
        const len = Math.hypot(tx, ty) || 1;
        return { px, py, tx: tx / len, ty: ty / len };
      };

      // Draw pairs of detailed fern pinnae from base toward arching tip
      for (let i = 0; i < pairs; i++) {
        const t = 0.14 + (i / (pairs - 1)) * 0.83;
        const { px, py, tx, ty } = evalCurve(t);
        const env = Math.sin(Math.pow(1 - (t - 0.12) / 0.88, 0.85) * Math.PI * 0.78);
        const pLen = Math.max(12, maxPinnaLen * env);
        const pWid = Math.max(6, pLen * 0.27);
        const baseAng = Math.atan2(ty, tx);

        for (const side of [-1, 1]) {
          const ang = baseAng + side * (1.06 - t * 0.25);
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(ang);

          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(pLen * 0.32, -pWid * 0.65, pLen * 0.66, -pWid * 0.42);
          ctx.quadraticCurveTo(pLen * 0.88, -pWid * 0.22, pLen, 0);
          ctx.quadraticCurveTo(pLen * 0.88, pWid * 0.22, pLen * 0.66, pWid * 0.42);
          ctx.quadraticCurveTo(pLen * 0.32, pWid * 0.65, 0, 0);
          ctx.closePath();

          const grad = ctx.createLinearGradient(0, 0, pLen, 0);
          grad.addColorStop(0, colDark);
          grad.addColorStop(0.55, colMid);
          grad.addColorStop(1, colLit);
          ctx.fillStyle = grad;
          ctx.fill();

          ctx.strokeStyle = '#0e140e';
          ctx.lineWidth = 2.2;
          ctx.stroke();

          ctx.strokeStyle = 'rgba(14, 20, 14, 0.55)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(3, 0);
          ctx.lineTo(pLen * 0.84, 0);
          ctx.stroke();

          ctx.restore();
        }
      }

      // Central woody dark-olive rachis stem
      ctx.strokeStyle = '#0f140f';
      ctx.lineWidth = 6.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x1, y1);
      ctx.stroke();

      ctx.strokeStyle = '#4e5b3b';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x1, y1);
      ctx.stroke();
    };

    // 4 arching coastal bracken fronds fanning gracefully from mossy base
    drawFrond(254, 504, 152, 344, 58, 174, 72, 14, true);
    drawFrond(262, 504, 368, 336, 456, 170, 74, 14, true);
    drawFrond(252, 504, 198, 266, 168, 62, 82, 16, false);
    drawFrond(260, 504, 326, 256, 362, 74, 80, 16, false);
  }

  const tex = finalizeCanvasTex(canvas, false);
  floraTextureCache.set('fernFrondCard', tex);
  return tex;
}

/**
 * 512px hand-painted alpha-cutout wild Breton heath:
 * tangled gnarled gorse twigs with muted dusty old-gold buds (#826932) &
 * drooping dusty-mauve heather sprays (#634a58) with Franco-Belgian ink linework.
 */
function getHeatherGorseCardTexture(): THREE.Texture {
  const cached = floraTextureCache.get('heatherGorseCard');
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const fb = makeFallbackTex(98, 76, 84, 255);
    floraTextureCache.set('heatherGorseCard', fb);
    return fb;
  }

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const rand = createRng(5527);

    // 1. Tangled gnarled low dark woody stems & spiky dark-olive gorse shoots
    const stems = 16;
    const stemTips: Array<{ x: number; y: number; ang: number; isHeather: boolean }> = [];
    for (let i = 0; i < stems; i++) {
      const u = (i + 0.5) / stems;
      const x0 = 148 + u * 216 + (rand() - 0.5) * 32;
      const y0 = size - 4;
      const spread = (u - 0.5) * 355 + (rand() - 0.5) * 44;
      const h = 195 + rand() * 235;
      const x1 = clamp(x0 + spread, 34, size - 34);
      const y1 = Math.max(46, y0 - h);
      const cx = x0 + spread * 0.45 + (rand() - 0.5) * 40;
      const cy = y0 - h * 0.54;

      // Woody stem + ink
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#111412';
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x1, y1);
      ctx.stroke();

      ctx.strokeStyle = '#383328';
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x1, y1);
      ctx.stroke();

      // Spiky dark-green gorse/heather foliage needles along stem
      for (let k = 0; k < 12; k++) {
        const t = 0.16 + (k / 11) * 0.8;
        const mt = 1 - t;
        const px = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
        const py = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
        for (const s of [-1, 1]) {
          const sa = Math.atan2(y1 - cy, x1 - cx) + s * (0.65 + rand() * 0.5);
          const sl = 18 + rand() * 20;
          ctx.strokeStyle = '#0f1410';
          ctx.lineWidth = 6.0;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + Math.cos(sa) * sl, py + Math.sin(sa) * sl);
          ctx.stroke();

          ctx.strokeStyle = k % 2 === 0 ? '#334129' : '#455436';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + Math.cos(sa) * sl, py + Math.sin(sa) * sl);
          ctx.stroke();
        }
      }

      stemTips.push({
        x: x1,
        y: y1,
        ang: Math.atan2(y1 - cy, x1 - cx),
        isHeather: i % 3 !== 1, // ~66% dusty mauve heather, ~34% dusty old-gold gorse buds
      });
    }

    // 2. Paint drooping dusty-mauve heather sprays & desaturated old-gold gorse buds along upper sprigs
    for (const tip of stemTips) {
      if (tip.isHeather) {
        // Clustered wild Breton heather bell florets along upper tip
        const florets = 14;
        for (let f = 0; f < florets; f++) {
          const back = f * 10.5;
          const fx = tip.x - Math.cos(tip.ang) * back + (rand() - 0.5) * 20;
          const fy = tip.y - Math.sin(tip.ang) * back + (rand() - 0.5) * 18;
          const r = 6.2 + rand() * 4.2;
          const tone = rand();
          ctx.fillStyle =
            tone < 0.35 ? '#59414f' : tone < 0.78 ? '#6d5061' : '#856577';
          ctx.strokeStyle = '#120f12';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.ellipse(fx, fy, r * 1.15, r * 0.85, rand() * Math.PI, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        // Muted dusty old-gold coastal gorse buds (realistic, never neon!)
        const buds = 10;
        for (let b = 0; b < buds; b++) {
          const back = b * 12;
          const bx = tip.x - Math.cos(tip.ang) * back + (rand() - 0.5) * 22;
          const by = tip.y - Math.sin(tip.ang) * back + (rand() - 0.5) * 18;
          const r = 6.5 + rand() * 4.5;
          const tone = rand();
          ctx.fillStyle =
            tone < 0.35 ? '#755e2c' : tone < 0.78 ? '#8b7035' : '#a48743';
          ctx.strokeStyle = '#14120c';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.ellipse(bx, by, r * 1.1, r * 0.78, rand() * Math.PI, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }
  }

  const tex = finalizeCanvasTex(canvas, false);
  floraTextureCache.set('heatherGorseCard', tex);
  return tex;
}

/**
 * 512px deeply incised Dolmen Celtic lozenge-spiral & interlace glyph texture
 * directly inspired by the carved right orthostat pillar in dolmen-combat.jpeg.
 */
function getDolmenRuneTexture(): THREE.Texture {
  const cached = floraTextureCache.get('dolmenRune');
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const fb = makeFallbackTex(96, 212, 202, 255);
    floraTextureCache.set('dolmenRune', fb);
    return fb;
  }

  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    const drawChiseled = (fn: () => void) => {
      // Deep dark chiseled shadow groove
      ctx.save();
      ctx.translate(-3, -3);
      ctx.strokeStyle = 'rgba(10, 15, 17, 0.90)';
      ctx.lineWidth = 9.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      fn();
      ctx.restore();

      // Soft spectral cyan halo inside carved channel
      ctx.save();
      ctx.strokeStyle = 'rgba(72, 188, 178, 0.38)';
      ctx.lineWidth = 11.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      fn();
      ctx.restore();

      // Crisp pale-cyan runic core
      ctx.save();
      ctx.strokeStyle = '#7ce2d6';
      ctx.lineWidth = 4.0;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      fn();
      ctx.restore();
    };

    const cx = w * 0.5;
    const cy = 126;

    // Upper Celtic spiral-lozenge medallion (dolmen-combat.jpeg right orthostat)
    drawChiseled(() => {
      ctx.beginPath();
      ctx.arc(cx, cy, 62, 0, Math.PI * 2);
      ctx.stroke();

      // Inner nested rotated Celtic diamond
      ctx.beginPath();
      ctx.moveTo(cx, cy - 42);
      ctx.lineTo(cx + 42, cy);
      ctx.lineTo(cx, cy + 42);
      ctx.lineTo(cx - 42, cy);
      ctx.closePath();
      ctx.stroke();

      // Central spiral coil
      ctx.beginPath();
      for (let i = 0; i <= 28; i++) {
        const u = i / 28;
        const a = u * Math.PI * 3.4;
        const r = 4 + u * 22;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    });

    // Descending carved vertical interlace band & spiral knots
    drawChiseled(() => {
      ctx.beginPath();
      ctx.moveTo(cx - 26, 196);
      ctx.lineTo(cx - 26, 466);
      ctx.moveTo(cx + 26, 196);
      ctx.lineTo(cx + 26, 466);
      ctx.stroke();

      // Braided figure-8 Celtic interlace ribbon inside vertical pillar band
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const u = i / 48;
        const py = 204 + u * 252;
        const px = cx + Math.sin(u * Math.PI * 5.0) * 16;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const u = i / 48;
        const py = 204 + u * 252;
        const px = cx - Math.sin(u * Math.PI * 5.0) * 16;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Flanking Breton spiral flourishes
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + side * 26, 250);
        ctx.quadraticCurveTo(cx + side * 66, 260, cx + side * 58, 294);
        ctx.quadraticCurveTo(cx + side * 52, 314, cx + side * 34, 306);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cx + side * 26, 368);
        ctx.quadraticCurveTo(cx + side * 62, 380, cx + side * 52, 412);
        ctx.stroke();
      }
    });
  }

  const tex = finalizeCanvasTex(canvas, false);
  floraTextureCache.set('dolmenRune', tex);
  return tex;
}

/**
 * 256x512 hand-inked medieval Breton lore stele inscription texture:
 * deeply chiseled dark shadow grooves with warm pale-gold & spectral-cyan luminous
 * Celtic compass-spiral crest, archaic Breton rune lines, and sunken Ys bell-wave sigil.
 */
function getLoreSteleGlyphTexture(): THREE.Texture {
  const cached = floraTextureCache.get('loreSteleGlyph');
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const fb = makeFallbackTex(224, 198, 128, 255);
    floraTextureCache.set('loreSteleGlyph', fb);
    return fb;
  }

  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    const drawCarved = (fn: () => void, accentCyan = false) => {
      // Deep dark granite chiseled groove offset
      ctx.save();
      ctx.translate(-3, -3);
      ctx.strokeStyle = 'rgba(8, 12, 14, 0.92)';
      ctx.lineWidth = 8.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      fn();
      ctx.restore();

      // Soft warm pale-gold / spectral-cyan carved halo
      ctx.save();
      ctx.strokeStyle = accentCyan
        ? 'rgba(114, 214, 204, 0.42)'
        : 'rgba(224, 186, 102, 0.38)';
      ctx.lineWidth = 10.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      fn();
      ctx.restore();

      // Luminous inner inscribed stroke
      ctx.save();
      ctx.strokeStyle = accentCyan ? '#98ece2' : '#efd38a';
      ctx.lineWidth = 3.8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      fn();
      ctx.restore();
    };

    const cx = w * 0.5;

    // Ornate carved frame border with clipped Celtic corners
    drawCarved(() => {
      ctx.beginPath();
      ctx.moveTo(46, 36);
      ctx.lineTo(w - 46, 36);
      ctx.lineTo(w - 28, 56);
      ctx.lineTo(w - 28, h - 56);
      ctx.lineTo(w - 46, h - 36);
      ctx.lineTo(46, h - 36);
      ctx.lineTo(28, h - 56);
      ctx.lineTo(28, 56);
      ctx.closePath();
      ctx.stroke();
    }, false);

    // Top Breton compass-rose & spiral-wave crest
    const cy = 122;
    drawCarved(() => {
      ctx.beginPath();
      ctx.arc(cx, cy, 48, 0, Math.PI * 2);
      ctx.stroke();

      // Cardinal star diamond
      ctx.beginPath();
      ctx.moveTo(cx, cy - 58);
      ctx.lineTo(cx + 18, cy - 18);
      ctx.lineTo(cx + 58, cy);
      ctx.lineTo(cx + 18, cy + 18);
      ctx.lineTo(cx, cy + 58);
      ctx.lineTo(cx - 18, cy + 18);
      ctx.lineTo(cx - 58, cy);
      ctx.lineTo(cx - 18, cy - 18);
      ctx.closePath();
      ctx.stroke();
    }, true);

    // 4 horizontal archaic Breton / Ogham inscription rows
    drawCarved(() => {
      const rowY = [224, 272, 320, 368];
      rowY.forEach((ry, idx) => {
        // Base horizontal ledger notch
        ctx.beginPath();
        ctx.moveTo(54, ry);
        ctx.lineTo(w - 54, ry);
        ctx.stroke();

        // Carved angular rune glyphs spaced along each ledger
        const glyphs = idx % 2 === 0 ? 5 : 4;
        for (let g = 0; g < glyphs; g++) {
          const gx = 68 + (g / Math.max(1, glyphs - 1)) * (w - 136);
          ctx.beginPath();
          ctx.moveTo(gx, ry - 14);
          ctx.lineTo(gx, ry + 14);
          if ((g + idx) % 3 === 0) {
            ctx.moveTo(gx - 9, ry - 8);
            ctx.lineTo(gx, ry - 14);
            ctx.lineTo(gx + 9, ry - 8);
          } else if ((g + idx) % 3 === 1) {
            ctx.moveTo(gx, ry - 10);
            ctx.lineTo(gx + 11, ry);
            ctx.lineTo(gx, ry + 10);
          } else {
            ctx.moveTo(gx - 8, ry - 10);
            ctx.lineTo(gx + 8, ry + 10);
          }
          ctx.stroke();
        }
      });
    }, false);

    // Bottom drowned Ys bell & twin Atlantic wave sigil
    drawCarved(() => {
      // Sunken bell silhouette
      ctx.beginPath();
      ctx.moveTo(cx - 24, 446);
      ctx.quadraticCurveTo(cx - 20, 410, cx, 404);
      ctx.quadraticCurveTo(cx + 20, 410, cx + 24, 446);
      ctx.closePath();
      ctx.stroke();

      // Wave ripples underneath
      ctx.beginPath();
      ctx.moveTo(58, 460);
      ctx.quadraticCurveTo(92, 448, 128, 460);
      ctx.quadraticCurveTo(164, 472, 198, 460);
      ctx.stroke();
    }, true);
  }

  const tex = finalizeCanvasTex(canvas, false);
  floraTextureCache.set('loreSteleGlyph', tex);
  return tex;
}

// ============================================================================
// 2. ORGANIC TAPERED BRANCH TUBE & PLANAR-CLEAVED GRANITE SCULPTORS
// ============================================================================

/**
 * Builds a true organically tapering, fluted, gnarled bark TubeGeometry along a spline
 * with root-buttress fluting near t=0 and mossy ambient-occlusion vertex colors.
 */
function buildTaperedBranchGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegs: number,
  radiusStart: number,
  radiusEnd: number,
  radialSegs: number,
  options?: {
    buttressFlute?: number;
    gnarlAmp?: number;
    seed?: number;
    baseMoss?: number;
  }
): THREE.BufferGeometry {
  const flute = options?.buttressFlute ?? 0;
  const gnarl = options?.gnarlAmp ?? 0.08;
  const seed = options?.seed ?? 1.0;
  const baseMoss = options?.baseMoss ?? 0.45;

  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const arcLen = Math.max(0.1, curve.getLength());

  const ringCount = tubularSegs + 1;
  const colCount = radialSegs + 1;
  const vertCount = ringCount * colCount;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const cMoss = new THREE.Color('#526340');
  const cDarkBark = new THREE.Color('#6f655c');
  const cMidBark = new THREE.Color('#9c9285');
  const cLitBark = new THREE.Color('#bab1a2');
  const tmpCol = new THREE.Color();
  const pt = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, pt);
    const N = frames.normals[i];
    const B = frames.binormals[i];

    // Smooth organic taper + optional root flare at base
    const flare = flute > 0 ? Math.pow(Math.max(0, 1 - t * 3.4), 2.0) * 0.48 : 0;
    const baseR = radiusStart * (1 - t) + radiusEnd * t;

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // Buttress ribs near base + gnarled twist ridges along length
      const fluteWave =
        flute > 0
          ? Math.pow(Math.max(0, 1 - t * 3.0), 1.6) *
            flute *
            (0.5 + 0.5 * Math.sin(theta * 4 + seed * 1.7))
          : 0;
      const gnarlWave =
        Math.sin(t * 9.5 + theta * 2 + seed * 3.1) * gnarl +
        Math.cos(t * 17.0 - theta * 3 + seed) * (gnarl * 0.45);

      const r = Math.max(0.012, baseR * (1 + flare + fluteWave + gnarlWave));

      v.set(
        pt.x + r * (cosT * N.x + sinT * B.x),
        pt.y + r * (cosT * N.y + sinT * B.y),
        pt.z + r * (cosT * N.z + sinT * B.z)
      );

      const idx = i * colCount + j;
      positions[idx * 3 + 0] = v.x;
      positions[idx * 3 + 1] = v.y;
      positions[idx * 3 + 2] = v.z;

      uvs[idx * 2 + 0] = u * Math.max(1, Math.round(radiusStart * 6));
      uvs[idx * 2 + 1] = t * arcLen * 0.85;

      // Mossy crevices near base/roots, weathered bark tones higher up
      const mossMix = clamp((1 - t * 2.1) * baseMoss + (sinT * 0.12), 0, 0.85);
      tmpCol.copy(cDarkBark).lerp(cMidBark, clamp(t * 1.15, 0, 1));
      if (t > 0.6) {
        tmpCol.lerp(cLitBark, (t - 0.6) * 0.45);
      }
      if (mossMix > 0) {
        tmpCol.lerp(cMoss, mossMix);
      }
      colors[idx * 3 + 0] = tmpCol.r;
      colors[idx * 3 + 1] = tmpCol.g;
      colors[idx * 3 + 2] = tmpCol.b;
    }
  }

  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * colCount + j;
      const b = (i + 1) * colCount + j;
      const c = (i + 1) * colCount + (j + 1);
      const d = i * colCount + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

interface CleavagePlane {
  nx: number;
  ny: number;
  nz: number;
  d: number;
}

/**
 * True Planar-Cleaved Angular Breton Granite Sculptor:
 * Cuts flat fractured cleavage facets, sharp ridges & beveled shoulders into stone
 * (ZERO smooth spheres or UFO ellipsoids!), computes box-projected UVs and face-normal moss/granite vertex colors.
 */
function buildCleavedGraniteGeometry(options: {
  rx: number;
  ry: number;
  rz: number;
  detail?: number;
  seed: number;
  wedgeSlopeX?: number;
  wedgeSlopeZ?: number;
  flatBottom?: number;
  flatTop?: number;
  planes?: CleavagePlane[];
  autoPlaneCount?: number;
  mossThresholdY?: number;
  mossStrength?: number;
  wetBaseY?: number;
  uvScale?: number;
}): THREE.BufferGeometry {
  const {
    rx,
    ry,
    rz,
    detail = 3,
    seed,
    wedgeSlopeX = 0,
    wedgeSlopeZ = 0,
    flatBottom,
    flatTop,
    planes,
    autoPlaneCount = 11,
    mossThresholdY = 0.25,
    mossStrength = 0.82,
    wetBaseY,
    uvScale = 0.42,
  } = options;

  const rng = createRng(seed * 73 + 19);
  const base = new THREE.IcosahedronGeometry(1.0, detail);
  const pos = base.attributes.position;

  // Build deterministic angular rock cleavage planes
  const cutPlanes: Array<{ n: THREE.Vector3; d: number }> = [];
  if (planes) {
    for (const p of planes) {
      cutPlanes.push({
        n: new THREE.Vector3(p.nx, p.ny, p.nz).normalize(),
        d: p.d,
      });
    }
  } else {
    for (let p = 0; p < autoPlaneCount; p++) {
      const theta = (p / autoPlaneCount) * Math.PI * 2 + (rng() - 0.5) * 0.55;
      const phi = (rng() - 0.5) * 1.45;
      const n = new THREE.Vector3(
        Math.cos(theta) * Math.cos(phi),
        Math.sin(phi),
        Math.sin(theta) * Math.cos(phi)
      ).normalize();
      const approxR = Math.hypot(n.x * rx, n.y * ry, n.z * rz);
      cutPlanes.push({ n, d: approxR * (0.64 + rng() * 0.22) });
    }
  }

  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i) * rx, pos.getY(i) * ry, pos.getZ(i) * rz);

    // Broad organic stone asymmetry
    const ang = Math.atan2(v.z, v.x);
    const warp = 1 + Math.sin(ang * 2 + seed) * 0.08 + Math.cos(ang * 3 - seed * 1.4) * 0.06;
    v.x *= warp;
    v.z *= warp;
    v.y += v.x * wedgeSlopeX + v.z * wedgeSlopeZ;

    // Planar rock-cleavage cuts — flattens facets sharply while preserving beveled edges
    for (let p = 0; p < cutPlanes.length; p++) {
      const pl = cutPlanes[p];
      const proj = v.dot(pl.n);
      if (proj > pl.d) {
        v.addScaledVector(pl.n, -(proj - pl.d) * 0.94);
      }
    }

    if (flatBottom !== undefined && v.y < flatBottom) {
      v.y = flatBottom + (v.y - flatBottom) * 0.06;
    }
    if (flatTop !== undefined && v.y > flatTop) {
      v.y = flatTop + (v.y - flatTop) * 0.08;
    }

    // Fine chisel rock grain micro-roughness
    const grain =
      Math.sin(v.x * 5.1 + v.y * 4.3 + seed) *
      Math.cos(v.z * 4.7 - v.y * 3.9 + seed * 1.3) *
      0.022;
    v.x += grain;
    v.y += grain * 0.7;
    v.z -= grain;

    pos.setXYZ(i, v.x, v.y, v.z);
  }

  // Convert to non-indexed only when indexed (IcosahedronGeometry is already non-indexed in Three r170)
  const faceted = base.index ? base.toNonIndexed() : base;
  if (faceted !== base) base.dispose();
  faceted.computeVertexNormals();

  const fPos = faceted.attributes.position;
  const fNorm = faceted.attributes.normal;
  const uvs = new Float32Array(fPos.count * 2);
  const cols = new Float32Array(fPos.count * 3);

  const cWet = new THREE.Color('#273135');
  const cDark = new THREE.Color('#424c50');
  const cMid = new THREE.Color('#5e686b');
  const cLit = new THREE.Color('#7a827d');
  const cLichen = new THREE.Color('#6c7967');
  const cMoss = new THREE.Color('#4d603a');
  const tmp = new THREE.Color();

  for (let i = 0; i < fPos.count; i++) {
    const px = fPos.getX(i);
    const py = fPos.getY(i);
    const pz = fPos.getZ(i);
    const nx = fNorm.getX(i);
    const ny = fNorm.getY(i);
    const nz = fNorm.getZ(i);

    // Box-projected UVs so granite grain & fissures never pinch at poles
    const ax = Math.abs(nx);
    const ay = Math.abs(ny);
    const az = Math.abs(nz);
    if (ay >= ax && ay >= az) {
      uvs[i * 2 + 0] = px * uvScale;
      uvs[i * 2 + 1] = pz * uvScale;
    } else if (ax >= az) {
      uvs[i * 2 + 0] = pz * uvScale;
      uvs[i * 2 + 1] = py * uvScale;
    } else {
      uvs[i * 2 + 0] = px * uvScale;
      uvs[i * 2 + 1] = py * uvScale;
    }

    const hNorm = clamp((py + ry) / (ry * 2), 0, 1);
    const facetTone = clamp(0.45 + ny * 0.35 + (nx * 0.14 - nz * 0.1), 0, 1);

    if (wetBaseY !== undefined && py < wetBaseY) {
      const wetT = clamp((py - (wetBaseY - 1.4)) / 1.4, 0, 1);
      tmp.copy(cWet).lerp(cDark, wetT);
    } else {
      tmp.copy(cDark).lerp(cMid, clamp(hNorm * 0.7 + facetTone * 0.45, 0, 1));
      if (facetTone > 0.58) {
        tmp.lerp(cLit, (facetTone - 0.58) * 1.45);
      }
      // Pale sea lichen on angled shoulders
      if (ny > 0.25 && hNorm > 0.45) {
        const lich = clamp((ny - 0.25) * 0.75 * (0.5 + 0.5 * Math.sin(px * 2.1 + pz * 1.8 + seed)), 0, 0.55);
        tmp.lerp(cLichen, lich);
      }
      // Rich mossy shelves on upward-facing cleaved ledges
      if (ny > 0.48 && py > mossThresholdY && mossStrength > 0) {
        const mBlend = clamp(((ny - 0.48) / 0.42) * mossStrength, 0, mossStrength);
        tmp.lerp(cMoss, mBlend);
      }
    }

    cols[i * 3 + 0] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  faceted.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  faceted.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return faceted;
}

// ============================================================================
// 3. HERO TREE BUILDER (11 Gnarled Multi-Branch Breton Oaks & Coastal Pines)
// ============================================================================

interface HeroTreeSpec {
  x: number;
  z: number;
  species: 'oak' | 'pine';
  scale: number;
  windYaw: number; // direction of Atlantic gale lean
  seed: number;
}

// 11 Hero Trees — verified grounded above sea level (y 2.27..7.71) & clear of spawn, trails, piers & battle stages!
const HERO_TREE_SPECS: ReadonlyArray<HeroTreeSpec> = [
  // Dramatic gnarled ancient Breton oaks framing the Dolmen (dolmen-combat.jpeg composition!)
  { x: -19.6, z: 16.8, species: 'oak', scale: 1.24, windYaw: 0.42, seed: 11 }, // Dolmen west guardian oak
  { x: -16.8, z: 10.8, species: 'oak', scale: 1.12, windYaw: 0.56, seed: 23 }, // Dolmen NW backdrop oak
  { x: -12.6, z: 14.0, species: 'oak', scale: 0.96, windYaw: 0.48, seed: 37 }, // Dolmen east bluff oak
  // Menhir bluff & southern headland trees
  { x: -21.2, z: 23.6, species: 'pine', scale: 1.22, windYaw: 0.38, seed: 47 }, // Southern headland storm pine
  { x: -29.2, z: 11.2, species: 'oak', scale: 1.28, windYaw: 0.34, seed: 59 }, // Menhir west ancient oak
  { x: -26.8, z: 1.8, species: 'pine', scale: 1.14, windYaw: 0.46, seed: 71 }, // Menhir northern crag pine
  // Dramatic outer western cliff crown silhouettes
  { x: -36.8, z: 14.2, species: 'pine', scale: 1.42, windYaw: 0.40, seed: 83 }, // High western cliff crown pine
  { x: -37.2, z: -1.5, species: 'pine', scale: 1.36, windYaw: 0.44, seed: 97 }, // Western sea-cliff sentinel pine
  // Chapel Islet wind-swept trees
  { x: 27.6, z: -17.2, species: 'pine', scale: 1.12, windYaw: 0.46, seed: 109 }, // Chapel islet windward pine
  { x: 21.0, z: -24.4, species: 'oak', scale: 1.04, windYaw: 0.36, seed: 127 }, // Behind ruined chapel oak
  // Eastern headland crowning storm-bent pine across the cove
  { x: 41.0, z: 12.0, species: 'pine', scale: 1.48, windYaw: 0.50, seed: 139 }, // Eastern headland pine
];

/**
 * Creates a gently domed/arched alpha-cutout foliage card geometry with smooth upward/outward
 * canopy normals (eliminating harsh flat-card toon shadow seams!) and per-vertex wind weights.
 */
function buildCanopyCardGeometry(
  width: number,
  height: number,
  clusterCenter: THREE.Vector3,
  worldPos: THREE.Vector3,
  euler: THREE.Euler,
  windPhase: number,
  tintColor: THREE.Color
): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(width, height, 2, 2);
  // Shift pivot near bottom-center stem attachment so cards radiate naturally from branch tips
  g.translate(0, height * 0.36, 0);

  const pos = g.attributes.position;
  const windWeights = new Float32Array(pos.count);
  const windPhases = new Float32Array(pos.count);
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const ly = pos.getY(i);
    const uNorm = lx / (width * 0.5);
    const vNorm = clamp((ly + height * 0.14) / height, 0, 1);

    // Subtle natural organic bough arch/cupping so planes never look flat from grazing angles
    const droop = -(uNorm * uNorm * 0.16 + vNorm * vNorm * 0.14) * Math.min(width, height);
    pos.setZ(i, droop);

    // Inner stem stays anchored (0.12), outer leaf tips flutter vigorously (1.0)
    windWeights[i] = clamp(0.12 + vNorm * 0.78 + Math.abs(uNorm) * 0.22, 0.1, 1.0);
    windPhases[i] = windPhase;

    // Gentle vertical ambient occlusion (darker near woody core, brighter storm-lit crown tips)
    const shade = 0.76 + vNorm * 0.28;
    colors[i * 3 + 0] = clamp(tintColor.r * shade, 0, 1.15);
    colors[i * 3 + 1] = clamp(tintColor.g * shade, 0, 1.15);
    colors[i * 3 + 2] = clamp(tintColor.b * shade, 0, 1.15);
  }

  const mat4 = new THREE.Matrix4().compose(
    worldPos,
    new THREE.Quaternion().setFromEuler(euler),
    new THREE.Vector3(1, 1, 1)
  );
  g.applyMatrix4(mat4);

  // Spherical canopy-outward + upward-biased normals so intersecting DoubleSide cards shade smoothly!
  const normAttr = g.attributes.normal;
  const nTmp = new THREE.Vector3();
  const vTmp = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    vTmp.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    nTmp.subVectors(vTmp, clusterCenter);
    if (nTmp.lengthSq() < 1e-4) nTmp.set(0, 1, 0);
    nTmp.normalize();
    nTmp.y = nTmp.y * 0.55 + 0.62;
    nTmp.normalize();
    normAttr.setXYZ(i, nTmp.x, nTmp.y, nTmp.z);
  }

  g.setAttribute('aWindWeight', new THREE.BufferAttribute(windWeights, 1));
  g.setAttribute('aWindPhase', new THREE.BufferAttribute(windPhases, 1));
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/**
 * Builds all 11 hero trees into 3 ultra-efficient merged BufferGeometries:
 * - woodGeom (flared mossy roots + twisted trunks + 4-6 primary & secondary branches)
 * - oakFoliageGeom (layered crossed alpha-cutout oak leaf boughs)
 * - pineFoliageGeom (layered crossed alpha-cutout maritime pine needle fans)
 */
function buildTreesFromSpecs(specs: ReadonlyArray<HeroTreeSpec>): {
  woodGeom: THREE.BufferGeometry;
  oakFoliageGeom: THREE.BufferGeometry;
  pineFoliageGeom: THREE.BufferGeometry;
} {
  const woodParts: THREE.BufferGeometry[] = [];
  const oakCardParts: THREE.BufferGeometry[] = [];
  const pineCardParts: THREE.BufferGeometry[] = [];

  const tmpTint = new THREE.Color();
  const tmpClusterCenter = new THREE.Vector3();
  const tmpCardPos = new THREE.Vector3();
  const tmpEuler = new THREE.Euler();

  for (const spec of specs) {
    const rng = createRng(spec.seed * 41);
    const baseY = getTerrainHeight(spec.x, spec.z);
    const isOak = spec.species === 'oak';
    const sc = spec.scale;

    // Atlantic gale blows primarily ESE (+X, +0.38 Z) modulated by tree windYaw
    const windDx = Math.cos(spec.windYaw);
    const windDz = Math.sin(spec.windYaw);
    const perpDx = -windDz;
    const perpDz = windDx;

    const trunkH = (isOak ? 4.2 + rng() * 0.9 : 5.1 + rng() * 1.1) * sc;
    const leanDist = (isOak ? 1.15 : 1.75) * sc;
    const baseRadius = (isOak ? 0.36 : 0.25) * sc;
    const topRadius = (isOak ? 0.13 : 0.10) * sc;

    // 1. Twisted wind-leaning gnarled trunk in world space
    const trunkPts = [
      new THREE.Vector3(spec.x, baseY - 0.55, spec.z),
      new THREE.Vector3(
        spec.x + windDx * leanDist * 0.16 + perpDx * (rng() - 0.5) * 0.35 * sc,
        baseY + trunkH * 0.28,
        spec.z + windDz * leanDist * 0.16 + perpDz * (rng() - 0.5) * 0.35 * sc
      ),
      new THREE.Vector3(
        spec.x + windDx * leanDist * 0.56 + perpDx * (rng() - 0.5) * 0.52 * sc,
        baseY + trunkH * 0.64,
        spec.z + windDz * leanDist * 0.56 + perpDz * (rng() - 0.5) * 0.52 * sc
      ),
      new THREE.Vector3(
        spec.x + windDx * leanDist + perpDx * (rng() - 0.5) * 0.36 * sc,
        baseY + trunkH,
        spec.z + windDz * leanDist + perpDz * (rng() - 0.5) * 0.36 * sc
      ),
    ];
    const trunkCurve = new THREE.CatmullRomCurve3(trunkPts);
    woodParts.push(
      buildTaperedBranchGeometry(trunkCurve, 12, baseRadius, topRadius, 8, {
        buttressFlute: isOak ? 0.26 : 0.15,
        gnarlAmp: isOak ? 0.12 : 0.08,
        seed: spec.seed,
        baseMoss: isOak ? 0.62 : 0.38,
      })
    );

    // 2. 3–4 Flared gripping mossy surface roots hugging the exact hillside slope!
    const rootCount = isOak ? 4 : 3;
    for (let r = 0; r < rootCount; r++) {
      const rAng = (r / rootCount) * Math.PI * 2 + (rng() - 0.5) * 0.55;
      const reach = (isOak ? 1.55 + rng() * 0.85 : 1.15 + rng() * 0.55) * sc;
      const midX = spec.x + Math.cos(rAng) * reach * 0.48;
      const midZ = spec.z + Math.sin(rAng) * reach * 0.48;
      const tipX = spec.x + Math.cos(rAng) * reach;
      const tipZ = spec.z + Math.sin(rAng) * reach;
      const midGroundY = getTerrainHeight(midX, midZ);
      const tipGroundY = getTerrainHeight(tipX, tipZ);

      const rootCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(
          spec.x + Math.cos(rAng) * baseRadius * 0.45,
          baseY + (isOak ? 0.56 : 0.38) * sc,
          spec.z + Math.sin(rAng) * baseRadius * 0.45
        ),
        new THREE.Vector3(midX, Math.max(midGroundY + 0.18 * sc, baseY - 0.05), midZ),
        new THREE.Vector3(tipX, tipGroundY - 0.36, tipZ),
      ]);
      woodParts.push(
        buildTaperedBranchGeometry(rootCurve, 7, baseRadius * 0.52, baseRadius * 0.11, 5, {
          gnarlAmp: 0.12,
          seed: spec.seed + r * 7.3,
          baseMoss: 0.72,
        })
      );
    }

    // Helper: spawn 4–6 organically tilted crossed alpha-cutout foliage cards around a branch tip
    const targetFoliageList = isOak ? oakCardParts : pineCardParts;
    const addBoughCluster = (
      tip: THREE.Vector3,
      dirX: number,
      dirZ: number,
      clusterScale: number,
      cardCount: number,
      phaseSeed: number
    ) => {
      tmpClusterCenter.set(tip.x, tip.y - 0.18 * clusterScale, tip.z);

      for (let c = 0; c < cardCount; c++) {
        const cAng = (c / cardCount) * Math.PI * 2 + (rng() - 0.5) * 0.65;
        const spreadR = (0.14 + rng() * 0.42) * clusterScale;
        const w = (isOak ? 1.55 + rng() * 0.62 : 1.72 + rng() * 0.68) * clusterScale;
        const h = (isOak ? 1.38 + rng() * 0.52 : 1.18 + rng() * 0.46) * clusterScale;

        // Slight downwind drift for storm-swept Breton silhouette
        tmpCardPos.set(
          tip.x + Math.cos(cAng) * spreadR + dirX * 0.24 * clusterScale,
          tip.y + (rng() - 0.32) * 0.46 * clusterScale,
          tip.z + Math.sin(cAng) * spreadR + dirZ * 0.24 * clusterScale
        );

        // Mix tilted bough planes (pitched 20°–65°) + steeper profile planes so crown has rich 3D volume from EVERY angle!
        const pitch =
          c % 3 === 0
            ? (isOak ? 0.55 : 0.78) + (rng() - 0.5) * 0.32
            : (isOak ? 0.22 : 0.36) + (rng() - 0.5) * 0.35;
        const yaw = cAng + (rng() - 0.5) * 0.45;
        const roll = (rng() - 0.5) * 0.55;
        tmpEuler.set(pitch, yaw, roll);

        // Painterly dark-gouache tonal variation per card
        const vTone = 0.88 + rng() * 0.22;
        tmpTint.setRGB(
          vTone * (isOak ? 1.02 : 0.96),
          vTone * (isOak ? 1.04 : 1.02),
          vTone * (isOak ? 0.94 : 0.98)
        );

        targetFoliageList.push(
          buildCanopyCardGeometry(w, h, tmpClusterCenter, tmpCardPos, tmpEuler, phaseSeed + c * 0.7, tmpTint)
        );
      }
    };

    // 3. 5–6 Crooked bifurcating primary branches + secondary forking sub-branches reaching downwind!
    const branchCount = isOak ? 6 : 5;
    for (let b = 0; b < branchCount; b++) {
      const tAnchor = (isOak ? 0.46 : 0.56) + (b / (branchCount - 1)) * (isOak ? 0.50 : 0.42);
      const origin = trunkCurve.getPointAt(clamp(tAnchor, 0.42, 0.98));

      // Fan branches radially while biasing strongly downwind (Atlantic gale sweep!)
      const radialAng = spec.windYaw + (b - (branchCount - 1) * 0.5) * (isOak ? 1.08 : 0.92) + (rng() - 0.5) * 0.35;
      const bDx = Math.cos(radialAng) * 0.68 + windDx * 0.48;
      const bDz = Math.sin(radialAng) * 0.68 + windDz * 0.48;
      const bLenNorm = Math.hypot(bDx, bDz) || 1;
      const nx = bDx / bLenNorm;
      const nz = bDz / bLenNorm;

      const reach = ((isOak ? 1.85 : 1.65) + rng() * 0.95) * sc * (1.12 - tAnchor * 0.28);
      const rise = ((isOak ? 0.68 : 0.28) + rng() * 0.65) * sc;

      const elbow = new THREE.Vector3(
        origin.x + nx * reach * 0.48 + perpDx * (rng() - 0.5) * 0.42 * sc,
        origin.y + rise * 0.68 + (rng() - 0.3) * 0.3 * sc,
        origin.z + nz * reach * 0.48 + perpDz * (rng() - 0.5) * 0.42 * sc
      );
      const tip = new THREE.Vector3(
        origin.x + nx * reach,
        origin.y + rise,
        origin.z + nz * reach
      );

      const pCurve = new THREE.CatmullRomCurve3([origin, elbow, tip]);
      const r0 = (baseRadius * (1 - tAnchor * 0.52)) * 0.56;
      const r1 = Math.max(0.035, r0 * 0.28);
      woodParts.push(
        buildTaperedBranchGeometry(pCurve, 7, r0, r1, 6, {
          gnarlAmp: 0.1,
          seed: spec.seed + b * 11.7,
          baseMoss: isOak ? 0.35 : 0.18,
        })
      );

      // Primary tip foliage cluster (4–5 layered cards)
      addBoughCluster(tip, nx, nz, sc * (0.92 + rng() * 0.24), isOak ? 5 : 4, spec.seed + b * 1.9);

      // Bifurcating secondary fork sub-branch sprouting off each primary limb
      const subOrigin = pCurve.getPointAt(0.48 + rng() * 0.22);
      const forkSign = b % 2 === 0 ? 1 : -1;
      const subAng = Math.atan2(nz, nx) + forkSign * (0.55 + rng() * 0.35);
      const subReach = reach * (0.48 + rng() * 0.22);
      const subTip = new THREE.Vector3(
        subOrigin.x + Math.cos(subAng) * subReach,
        subOrigin.y + (0.28 + rng() * 0.46) * sc,
        subOrigin.z + Math.sin(subAng) * subReach
      );
      const subMid = new THREE.Vector3(
        (subOrigin.x + subTip.x) * 0.5,
        (subOrigin.y + subTip.y) * 0.5 + 0.18 * sc,
        (subOrigin.z + subTip.z) * 0.5
      );
      const subCurve = new THREE.CatmullRomCurve3([subOrigin, subMid, subTip]);
      woodParts.push(
        buildTaperedBranchGeometry(subCurve, 5, r0 * 0.52, 0.028 * sc, 5, {
          gnarlAmp: 0.08,
          seed: spec.seed + b * 19.3,
          baseMoss: 0.15,
        })
      );

      // Secondary fork foliage cluster (3–4 layered cards)
      addBoughCluster(
        subTip,
        Math.cos(subAng),
        Math.sin(subAng),
        sc * (0.78 + rng() * 0.2),
        isOak ? 4 : 3,
        spec.seed + b * 3.1 + 5.0
      );
    }

    // 4. Windswept crown apex foliage cluster
    const crownTip = trunkCurve.getPointAt(1.0);
    addBoughCluster(
      new THREE.Vector3(crownTip.x + windDx * 0.32 * sc, crownTip.y + 0.18 * sc, crownTip.z + windDz * 0.32 * sc),
      windDx,
      windDz,
      sc * 1.08,
      isOak ? 6 : 5,
      spec.seed + 42.0
    );
  }

  const woodGeom = mergeGeometries(woodParts, false);
  const oakFoliageGeom = mergeGeometries(oakCardParts, true);
  const pineFoliageGeom = mergeGeometries(pineCardParts, true);

  woodParts.forEach((g) => g.dispose());
  oakCardParts.forEach((g) => g.dispose());
  pineCardParts.forEach((g) => g.dispose());

  return { woodGeom, oakFoliageGeom, pineFoliageGeom };
}

// ============================================================================
// 4. CROSSED-CARD MOORLAND BOTANICAL GEOMETRIES (Grass, Bracken Fern, Heather/Gorse)
// ============================================================================

/**
 * Builds an intersecting curved botanical tuft from N alpha-cutout cards with
 * upward-biased smooth normals so zero harsh flat-card lighting seams appear.
 */
function buildCrossedBotanicalCardGeometry(
  planes: number,
  width: number,
  height: number,
  splayTilt: number,
  archDrop: number
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const posVec = new THREE.Vector3();
  const sclVec = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < planes; i++) {
    const yaw = (i / planes) * Math.PI + (planes === 4 ? 0.22 : 0);
    const g = new THREE.PlaneGeometry(width, height, 1, 2);
    g.translate(0, height * 0.5, 0);

    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const cols = new Float32Array(pos.count * 3);

    for (let v = 0; v < pos.count; v++) {
      const py = pos.getY(v);
      const hNorm = clamp(py / height, 0, 1);
      // Graceful outward wind/arch curve
      pos.setZ(v, hNorm * hNorm * archDrop);
      // Smooth upward-biased normal so all crossed cards light harmoniously
      norm.setXYZ(v, 0, 0.94, 0.34);

      // Subtle grounded root ambient occlusion
      const ao = 0.72 + hNorm * 0.32;
      cols[v * 3 + 0] = ao;
      cols[v * 3 + 1] = ao;
      cols[v * 3 + 2] = ao;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));

    const offsetR = planes >= 4 ? width * 0.12 : 0;
    posVec.set(Math.cos(yaw) * offsetR, 0, Math.sin(yaw) * offsetR);
    euler.set(splayTilt, yaw, 0);
    quat.setFromEuler(euler);
    mat4.compose(posVec, quat, sclVec);
    g.applyMatrix4(mat4);

    // Re-bias normals upward after rotation
    for (let v = 0; v < norm.count; v++) {
      const nx = norm.getX(v) * 0.28;
      const ny = 0.94;
      const nz = norm.getZ(v) * 0.28;
      const inv = 1 / Math.hypot(nx, ny, nz);
      norm.setXYZ(v, nx * inv, ny * inv, nz * inv);
    }

    parts.push(g);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

// ============================================================================
// 5. GPU WIND-RIPPLING ALPHA-CUTOUT BOTANICAL SHADER MATERIALS
// ============================================================================

function createTreeFoliageWindMaterial(
  map: THREE.Texture,
  uTimeUniform: { value: number },
  swayAmp: number,
  emissiveHex: string,
  cacheKey: string
): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: new THREE.Color('#ffffff'),
    map,
    gradientMap: createToonGradientTexture(),
    emissive: new THREE.Color(emissiveHex),
    emissiveIntensity: 0.26,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    vertexColors: true,
    fog: true,
  });

  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `
        #include <common>
        uniform float uTime;
        attribute float aWindWeight;
        attribute float aWindPhase;
        `
      )
      .replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float boughGust = sin(uTime * 2.15 + position.x * 0.22 + position.z * 0.18 + aWindPhase) * ${swayAmp.toFixed(3)};
        float leafShudder = sin(uTime * 5.8 + position.x * 1.45 + position.y * 1.2 + aWindPhase * 2.3) * ${(swayAmp * 0.34).toFixed(3)};
        float liftFlutter = cos(uTime * 4.2 + position.z * 1.1 + aWindPhase) * ${(swayAmp * 0.22).toFixed(3)};
        float w = aWindWeight;
        transformed.x += (boughGust + leafShudder) * w;
        transformed.z += (boughGust * 0.45 + leafShudder * 0.55) * w;
        transformed.y += liftFlutter * w;
        `
      );
  };

  return mat;
}

function createGroundFloraWindMaterial(
  map: THREE.Texture,
  uTimeUniform: { value: number },
  windAmp: number,
  heightRef: number,
  emissiveHex: string,
  cacheKey: string
): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: new THREE.Color('#ffffff'),
    map,
    gradientMap: createToonGradientTexture(),
    emissive: new THREE.Color(emissiveHex),
    emissiveIntensity: 0.22,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    vertexColors: true,
    fog: true,
  });

  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `
        #include <common>
        uniform float uTime;
        `
      )
      .replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float tipFlex = clamp(position.y / ${heightRef.toFixed(3)}, 0.0, 1.0);
        tipFlex = tipFlex * tipFlex;
        vec3 instOrigin = vec3(0.0);
        vec3 worldWindDir = vec3(0.92, 0.0, 0.39);
        vec3 localWindDir = worldWindDir;
        #ifdef USE_INSTANCING
          instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          vec3 cX = normalize(instanceMatrix[0].xyz);
          vec3 cY = normalize(instanceMatrix[1].xyz);
          vec3 cZ = normalize(instanceMatrix[2].xyz);
          localWindDir = vec3(dot(worldWindDir, cX), dot(worldWindDir, cY), dot(worldWindDir, cZ));
        #endif
        // Visible traveling Atlantic gale waves sweeping WNW -> ESE across the coastal moorland
        float travelWave = sin(dot(instOrigin.xz, vec2(0.21, 0.10)) - uTime * 2.55) * 0.5 + 0.5;
        travelWave = travelWave * travelWave;
        float crossSwell = sin(dot(instOrigin.xz, vec2(-0.15, 0.26)) - uTime * 3.7) * 0.28;
        float microFlutter = sin(uTime * 7.2 + instOrigin.x * 1.4 + instOrigin.z * 1.1) * 0.14;
        float bend = (0.34 + travelWave * 0.92 + crossSwell + microFlutter) * ${windAmp.toFixed(3)};
        transformed += localWindDir * (bend * tipFlex);
        transformed.y -= abs(bend) * 0.22 * tipFlex;
        `
      );
  };

  return mat;
}

// ============================================================================
// 6. MONUMENTAL SCULPTED BRETON DOLMEN (Chiseled Planar Granite + Moss + Oak Roots)
// ============================================================================

/**
 * Sculpted thick draping moss-blanket pad hugging the top bevels of the Dolmen capstone & orthostats.
 */
function buildMossBlanketGeometry(
  width: number,
  depth: number,
  thickness: number,
  drapeDrop: number,
  seed: number
): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(width, depth, 10, 7);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const cDeep = new THREE.Color('#3a4a2a');
  const cMid = new THREE.Color('#4f6339');
  const cLit = new THREE.Color('#637645');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vz = pos.getZ(i);
    const nx = vx / (width * 0.5);
    const nz = vz / (depth * 0.5);
    const edgeR = Math.hypot(nx, nz);

    // Organic scalloped draping overhang over cleaved granite edges
    const ripple =
      Math.sin(vx * 3.4 + seed) * 0.065 +
      Math.cos(vz * 4.1 - seed * 1.6) * 0.055;
    const crown = Math.max(0, 1 - edgeR * edgeR) * thickness;
    const drop = Math.max(0, edgeR - 0.68) * drapeDrop * (1 + Math.sin(Math.atan2(vz, vx) * 5 + seed) * 0.35);

    pos.setY(i, crown - drop + ripple);

    tmp.copy(cDeep).lerp(cMid, clamp(1 - edgeR * 0.55, 0, 1));
    if (crown > thickness * 0.45) {
      tmp.lerp(cLit, clamp((crown / thickness - 0.45) * 1.2, 0, 0.7));
    }
    cols[i * 3 + 0] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}

const SculptedBretonDolmen: React.FC<{ outlineMat: THREE.MeshBasicMaterial }> = ({ outlineMat }) => {
  const breach = WORLD_LANDMARKS.spectralBreach;
  const baseY = useMemo(() => getTerrainHeight(breach.x, breach.z), [breach.x, breach.z]);

  const graveMistRefs = useRef<Array<THREE.Mesh | null>>([]);
  const breachLightRef = useRef<THREE.PointLight>(null);
  const wispRefs = useRef<Array<THREE.Mesh | null>>([]);

  const {
    leftOrthostatGeom,
    rightOrthostatGeom,
    backSlabGeom,
    capstoneGeom,
    capMossGeom,
    leftMossGeom,
    rightMossGeom,
    rootsGeom,
    offeringRockGeoms,
    thresholdGeom,
    stoneMat,
    mossBlanketMat,
    rootBarkMat,
    runeTex,
    graveMistMats,
    wispMat,
    wisps,
  } = useMemo(() => {
    // Left cleaved granite orthostat — sharp flat interior & front cleaved planes
    const leftP = buildCleavedGraniteGeometry({
      rx: 1.04,
      ry: 1.42,
      rz: 1.02,
      detail: 3,
      seed: 14.2,
      wedgeSlopeX: 0.14,
      flatBottom: -1.35,
      planes: [
        { nx: 1.0, ny: 0.12, nz: 0.05, d: 0.68 },   // Sharp flat inner portal face
        { nx: -0.92, ny: 0.34, nz: 0.16, d: 0.82 }, // Angled outer bevel
        { nx: 0.08, ny: 0.08, nz: 0.99, d: 0.74 },  // Flat chiseled front face
        { nx: -0.14, ny: 0.12, nz: -0.98, d: 0.78 },
        { nx: 0.24, ny: 0.96, nz: 0.12, d: 1.05 },  // Flat tilted capstone seat
        { nx: -0.52, ny: 0.78, nz: 0.34, d: 0.98 },
        { nx: 0.56, ny: 0.64, nz: -0.52, d: 0.96 },
      ],
      mossThresholdY: 0.38,
      mossStrength: 0.86,
      uvScale: 0.48,
    });

    // Right towering cleaved granite orthostat — broad flat front face for incised Celtic runes
    const rightP = buildCleavedGraniteGeometry({
      rx: 1.12,
      ry: 1.66,
      rz: 1.08,
      detail: 3,
      seed: 29.7,
      wedgeSlopeX: -0.12,
      flatBottom: -1.52,
      planes: [
        { nx: -1.0, ny: 0.10, nz: 0.06, d: 0.72 },  // Flat inner portal face
        { nx: 0.90, ny: 0.38, nz: -0.14, d: 0.88 }, // Outer cleaved face
        { nx: -0.06, ny: 0.05, nz: 0.99, d: 0.76 }, // Flat chiseled front rune face!
        { nx: 0.12, ny: 0.14, nz: -0.98, d: 0.84 },
        { nx: -0.22, ny: 0.96, nz: 0.10, d: 1.24 }, // Flat capstone bearing face
        { nx: 0.55, ny: 0.76, nz: 0.32, d: 1.12 },
        { nx: -0.45, ny: 0.68, nz: -0.58, d: 1.16 },
      ],
      mossThresholdY: 0.42,
      mossStrength: 0.86,
      uvScale: 0.46,
    });

    // Rear low fractured chamber backstone grounding the Dolmen interior
    const backSlab = buildCleavedGraniteGeometry({
      rx: 1.35,
      ry: 0.72,
      rz: 0.52,
      detail: 2,
      seed: 41.3,
      flatBottom: -0.65,
      autoPlaneCount: 9,
      mossThresholdY: 0.18,
      mossStrength: 0.78,
      uvScale: 0.5,
    });

    // MASSIVE IRREGULAR ANGLED SPLIT-GRANITE CAPSTONE (straight out of dolmen-combat.jpeg — ZERO smooth ellipsoid!)
    const cap = buildCleavedGraniteGeometry({
      rx: 2.58,
      ry: 0.88,
      rz: 1.38,
      detail: 3,
      seed: 67.5,
      wedgeSlopeX: 0.12,
      planes: [
        // Sharp flat resting underside so capstone locks convincingly onto both pillars
        { nx: 0.04, ny: -1.0, nz: 0.02, d: 0.48 },
        // Broad chiseled upper-front fractured granite slope
        { nx: -0.08, ny: 0.76, nz: 0.64, d: 0.92 },
        // Sharp flat upper-top slab bevel
        { nx: -0.14, ny: 0.98, nz: -0.12, d: 0.66 },
        // Sheer broken vertical-angled front brow face (classic cleaved megalith look!)
        { nx: 0.05, ny: -0.08, nz: 0.99, d: 0.96 },
        // Back cleaved slab wall
        { nx: -0.08, ny: 0.18, nz: -0.98, d: 0.96 },
        // Left fractured wedge overhang
        { nx: -0.94, ny: 0.30, nz: 0.16, d: 2.08 },
        { nx: -0.78, ny: -0.52, nz: 0.34, d: 1.92 },
        // Right thicker cleaved butt-end
        { nx: 0.92, ny: 0.34, nz: -0.18, d: 2.16 },
        { nx: 0.84, ny: 0.48, nz: 0.24, d: 2.05 },
        // Diagonal crest ridge fracture
        { nx: 0.32, ny: 0.84, nz: 0.44, d: 0.98 },
      ],
      mossThresholdY: 0.12,
      mossStrength: 0.9,
      uvScale: 0.38,
    });

    // Layered sculpted green-brown moss blankets draping over capstone & orthostats
    const capMoss = buildMossBlanketGeometry(3.7, 1.55, 0.24, 0.44, 12.1);
    const leftMoss = buildMossBlanketGeometry(1.48, 1.35, 0.18, 0.38, 22.4);
    const rightMoss = buildMossBlanketGeometry(1.56, 1.42, 0.19, 0.42, 33.7);

    // 7 Twisting tapered gnarled oak roots gripping & climbing the ancient Dolmen stones!
    const rootDefs: Array<{ pts: Array<[number, number, number]>; r0: number; r1: number; seed: number }> = [
      {
        pts: [
          [-3.1, -0.45, 1.15],
          [-2.25, 0.18, 0.82],
          [-1.68, 0.95, 0.62],
          [-1.28, 1.85, 0.48],
          [-0.65, 2.48, 0.54],
        ],
        r0: 0.15,
        r1: 0.035,
        seed: 1.1,
      },
      {
        pts: [
          [-2.85, -0.35, -0.92],
          [-1.95, 0.36, -0.68],
          [-1.54, 1.32, -0.52],
          [-1.08, 2.28, -0.26],
        ],
        r0: 0.13,
        r1: 0.032,
        seed: 2.3,
      },
      {
        pts: [
          [-2.35, -0.25, 0.25],
          [-1.82, 0.65, 0.15],
          [-1.42, 1.52, -0.22],
          [-0.85, 2.15, -0.45],
        ],
        r0: 0.10,
        r1: 0.028,
        seed: 3.7,
      },
      {
        pts: [
          [2.95, -0.45, 0.95],
          [2.15, 0.32, 0.68],
          [1.68, 1.18, 0.56],
          [1.26, 2.15, 0.38],
          [0.72, 2.68, 0.22],
        ],
        r0: 0.14,
        r1: 0.035,
        seed: 4.5,
      },
      {
        pts: [
          [2.55, -0.40, -1.05],
          [1.82, 0.48, -0.76],
          [1.45, 1.56, -0.54],
          [0.82, 2.62, -0.42],
        ],
        r0: 0.12,
        r1: 0.03,
        seed: 5.9,
      },
      {
        pts: [
          [2.25, -0.30, 0.05],
          [1.76, 0.72, -0.24],
          [1.46, 1.75, 0.12],
          [1.08, 2.46, 0.44],
        ],
        r0: 0.095,
        r1: 0.026,
        seed: 7.2,
      },
      // Ground-hugging gnarled surface root stretching toward flanking boulders
      {
        pts: [
          [-2.6, -0.28, 1.45],
          [-1.85, 0.06, 1.65],
          [-1.05, 0.04, 1.42],
        ],
        r0: 0.11,
        r1: 0.03,
        seed: 8.8,
      },
    ];
    const rootParts = rootDefs.map((rd) =>
      buildTaperedBranchGeometry(
        new THREE.CatmullRomCurve3(rd.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))),
        12,
        rd.r0,
        rd.r1,
        6,
        { gnarlAmp: 0.14, seed: rd.seed, baseMoss: 0.68 }
      )
    );
    const mergedRoots = mergeGeometries(rootParts, false);
    rootParts.forEach((p) => p.dispose());

    // 5 Flanking cleaved mossy offering rocks around the Dolmen base
    const offeringSpecs: Array<{ rx: number; ry: number; rz: number; seed: number }> = [
      { rx: 0.92, ry: 0.56, rz: 0.74, seed: 101 },
      { rx: 1.04, ry: 0.68, rz: 0.84, seed: 109 },
      { rx: 0.76, ry: 0.48, rz: 0.68, seed: 117 },
      { rx: 0.86, ry: 0.54, rz: 0.72, seed: 125 },
      { rx: 0.74, ry: 0.62, rz: 0.64, seed: 133 },
    ];
    const offeringGeoms = offeringSpecs.map((os) =>
      buildCleavedGraniteGeometry({
        rx: os.rx,
        ry: os.ry,
        rz: os.rz,
        detail: 2,
        seed: os.seed,
        flatBottom: -os.ry * 0.75,
        autoPlaneCount: 9,
        mossThresholdY: 0.12,
        mossStrength: 0.82,
        uvScale: 0.55,
      })
    );

    // Flat broken mossy threshold flagstones
    const tParts: THREE.BufferGeometry[] = [];
    const threshSpecs: Array<[number, number, number, number, number, number]> = [
      [0.0, 0.02, 0.25, 1.35, 0.14, 0.92],
      [-0.95, -0.02, 1.32, 0.78, 0.12, 0.64],
      [0.98, 0.0, 1.24, 0.86, 0.12, 0.62],
      [0.08, -0.03, 1.98, 0.92, 0.11, 0.58],
    ];
    threshSpecs.forEach(([fx, fy, fz, rx, ry, rz], idx) => {
      const g = buildCleavedGraniteGeometry({
        rx,
        ry,
        rz,
        detail: 2,
        seed: 201 + idx * 17,
        flatBottom: -ry * 0.6,
        flatTop: ry * 0.72,
        autoPlaneCount: 7,
        mossThresholdY: 0.01,
        mossStrength: 0.45,
        uvScale: 0.6,
      });
      g.rotateY(idx * 0.62 - 0.3);
      g.translate(fx, fy, fz);
      tParts.push(g);
    });
    const mergedThreshold = mergeGeometries(tParts, false);
    tParts.forEach((p) => p.dispose());

    const barkTex = getGnarledBarkTexture();
    const sMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'granite',
      textureRepeat: 2,
      rimColor: '#76a8a3',
      rimStrength: 0.18,
    });
    const mMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#ffffff'),
      map: createCrosshatchTexture(3),
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });
    const rMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#c8c2b4'),
      map: barkTex,
      bumpMap: barkTex,
      bumpScale: 0.075,
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });

    const gMistMats = [
      createMistShaderMaterial(2.1, 0.36, '#62aca6'),
      createMistShaderMaterial(5.4, 0.28, '#548b8d'),
      createMistShaderMaterial(8.7, 0.24, '#739f9f'),
    ];

    const rng = createRng(8841);
    const wispList = Array.from({ length: 10 }, (_, idx) => ({
      angle: (idx / 10) * Math.PI * 2,
      radius: 0.42 + rng() * 1.48,
      height: 0.22 + rng() * 1.72,
      speed: 0.45 + rng() * 0.48,
      phase: rng() * Math.PI * 2,
    }));

    return {
      leftOrthostatGeom: leftP,
      rightOrthostatGeom: rightP,
      backSlabGeom: backSlab,
      capstoneGeom: cap,
      capMossGeom: capMoss,
      leftMossGeom: leftMoss,
      rightMossGeom: rightMoss,
      rootsGeom: mergedRoots,
      offeringRockGeoms: offeringGeoms,
      thresholdGeom: mergedThreshold,
      stoneMat: sMat,
      mossBlanketMat: mMat,
      rootBarkMat: rMat,
      runeTex: getDolmenRuneTexture(),
      graveMistMats: gMistMats,
      wispMat: new THREE.MeshBasicMaterial({
        color: '#6ce0d2',
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      wisps: wispList,
    };
  }, []);

  useEffect(() => {
    return () => {
      leftOrthostatGeom.dispose();
      rightOrthostatGeom.dispose();
      backSlabGeom.dispose();
      capstoneGeom.dispose();
      capMossGeom.dispose();
      leftMossGeom.dispose();
      rightMossGeom.dispose();
      rootsGeom.dispose();
      offeringRockGeoms.forEach((g) => g.dispose());
      thresholdGeom.dispose();
      stoneMat.dispose();
      mossBlanketMat.dispose();
      rootBarkMat.dispose();
      graveMistMats.forEach((m) => m.dispose());
      wispMat.dispose();
    };
  }, [
    leftOrthostatGeom,
    rightOrthostatGeom,
    backSlabGeom,
    capstoneGeom,
    capMossGeom,
    leftMossGeom,
    rightMossGeom,
    rootsGeom,
    offeringRockGeoms,
    thresholdGeom,
    stoneMat,
    mossBlanketMat,
    rootBarkMat,
    graveMistMats,
    wispMat,
  ]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    for (let i = 0; i < graveMistMats.length; i++) {
      graveMistMats[i].uniforms.uTime.value = t * (0.9 + i * 0.2);
      const mesh = graveMistRefs.current[i];
      if (mesh) {
        mesh.rotation.z = t * (i % 2 === 0 ? 0.14 : -0.11);
      }
    }

    if (breachLightRef.current) {
      breachLightRef.current.intensity = 3.8 + Math.sin(t * 2.1) * 0.7;
    }

    for (let i = 0; i < wisps.length; i++) {
      const m = wispRefs.current[i];
      if (!m) continue;
      const w = wisps[i];
      const a = w.angle + t * w.speed;
      const y = ((w.height + t * 0.34) % 1.95) + 0.18;
      const r = w.radius * (1.0 - y * 0.12);
      m.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      m.rotation.y = t * 1.5;
      const s = 0.036 * (1.0 - Math.abs(y - 1.0) * 0.35);
      m.scale.setScalar(Math.max(0.015, s));
    }
  });

  const offeringTransforms: Array<{ pos: [number, number, number]; rot: [number, number, number] }> = [
    { pos: [-2.55, 0.12, 0.85], rot: [0.06, 0.45, -0.08] },
    { pos: [2.62, 0.16, 0.68], rot: [-0.04, -0.58, 0.06] },
    { pos: [-2.05, 0.05, -1.38], rot: [0.08, 1.32, 0.04] },
    { pos: [2.15, 0.08, -1.28], rot: [-0.05, -1.15, -0.05] },
    { pos: [2.32, 0.14, 1.72], rot: [0.04, -0.42, 0.08] },
  ];

  return (
    <group position={[breach.x, baseY - 0.14, breach.z]} rotation={[0, 0.58, 0]}>
      {/* Flat broken mossy threshold flagstones */}
      <mesh geometry={thresholdGeom} material={stoneMat} receiveShadow castShadow />

      {/* Rear low chamber backstone */}
      <mesh position={[-0.06, 0.38, -1.52]} rotation={[0.04, 0.12, -0.04]} geometry={backSlabGeom} material={stoneMat} castShadow receiveShadow />

      {/* Left colossal cleaved granite orthostat + moss blanket + faint carved runes */}
      <group position={[-1.44, 0.96, -0.06]} rotation={[0.05, 0.22, -0.14]}>
        <mesh geometry={leftOrthostatGeom} material={stoneMat} castShadow receiveShadow />
        <mesh geometry={leftOrthostatGeom} material={outlineMat} scale={[1.015, 1.012, 1.015]} />
        <mesh position={[-0.14, 1.06, 0.04]} rotation={[0.08, 0.1, 0.24]} geometry={leftMossGeom} material={mossBlanketMat} receiveShadow />
        <mesh position={[0.08, 0.04, 0.78]} rotation={[0, -0.08, 0]}>
          <planeGeometry args={[0.56, 1.12]} />
          <meshStandardMaterial
            map={runeTex}
            emissiveMap={runeTex}
            color="#56b8b0"
            emissive="#48bfb5"
            emissiveIntensity={0.55}
            transparent
            alphaTest={0.08}
            depthWrite={false}
            roughness={0.5}
          />
        </mesh>
      </group>

      {/* Right towering cleaved granite orthostat + moss blanket + deeply incised Celtic medallion & interlace */}
      <group position={[1.48, 1.14, 0.08]} rotation={[-0.04, -0.20, 0.11]}>
        <mesh geometry={rightOrthostatGeom} material={stoneMat} castShadow receiveShadow />
        <mesh geometry={rightOrthostatGeom} material={outlineMat} scale={[1.015, 1.012, 1.015]} />
        <mesh position={[0.14, 1.24, -0.02]} rotation={[0.06, -0.12, -0.22]} geometry={rightMossGeom} material={mossBlanketMat} receiveShadow />
        <mesh position={[-0.06, 0.06, 0.80]} rotation={[0, 0.05, 0]}>
          <planeGeometry args={[0.78, 1.56]} />
          <meshStandardMaterial
            map={runeTex}
            emissiveMap={runeTex}
            color="#62ccc2"
            emissive="#4fc8be"
            emissiveIntensity={0.92}
            transparent
            alphaTest={0.08}
            depthWrite={false}
            roughness={0.48}
          />
        </mesh>
      </group>

      {/* Colossal chiseled split-granite angled capstone slab + draped moss blanket */}
      <group position={[0.06, 2.52, 0.02]} rotation={[0.08, -0.07, 0.17]}>
        <mesh geometry={capstoneGeom} material={stoneMat} castShadow receiveShadow />
        <mesh geometry={capstoneGeom} material={outlineMat} scale={[1.012, 1.016, 1.014]} />
        <mesh position={[-0.12, 0.64, 0.14]} rotation={[0.14, 0.04, 0.06]} geometry={capMossGeom} material={mossBlanketMat} castShadow receiveShadow />
      </group>

      {/* Twisting gnarled tapered oak roots gripping & climbing the Dolmen orthostats */}
      <mesh geometry={rootsGeom} material={rootBarkMat} castShadow receiveShadow />

      {/* Flanking chiseled mossy granite offering boulders */}
      {offeringRockGeoms.map((g, idx) => (
        <mesh
          key={idx}
          position={offeringTransforms[idx].pos}
          rotation={offeringTransforms[idx].rot}
          geometry={g}
          material={stoneMat}
          castShadow
          receiveShadow
        />
      ))}

      {/* Low swirling ghostly grave mist pooling softly around & under the Dolmen arch */}
      <mesh
        ref={(el) => {
          graveMistRefs.current[0] = el;
        }}
        position={[0, 0.24, 0.25]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={graveMistMats[0]}
        renderOrder={4}
      >
        <planeGeometry args={[5.8, 5.2]} />
      </mesh>
      <mesh
        ref={(el) => {
          graveMistRefs.current[1] = el;
        }}
        position={[0, 0.72, 0.36]}
        rotation={[0, 0.22, 0]}
        material={graveMistMats[1]}
        renderOrder={4}
      >
        <planeGeometry args={[3.6, 1.75]} />
      </mesh>
      <mesh
        ref={(el) => {
          graveMistRefs.current[2] = el;
        }}
        position={[0, 0.58, -0.35]}
        rotation={[0, -0.45, 0]}
        material={graveMistMats[2]}
        renderOrder={4}
      >
        <planeGeometry args={[3.3, 1.55]} />
      </mesh>

      {wisps.map((_, idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            wispRefs.current[idx] = el;
          }}
          material={wispMat}
        >
          <octahedronGeometry args={[1, 0]} />
        </mesh>
      ))}

      <pointLight
        ref={breachLightRef}
        position={[0, 1.18, 0.22]}
        color="#4fc2b8"
        intensity={3.8}
        distance={13}
        decay={1.85}
      />
    </group>
  );
};

// ============================================================================
// 7. CRAGGY MULTI-TIERED BRETON SEA STACKS (Clustered Angular Basalt Columns)
// ============================================================================

function buildAngularBasaltSeaStack(stack: SeaStackDef): THREE.BufferGeometry {
  const rng = createRng(stack.seed * 131 + 29);
  const parts: THREE.BufferGeometry[] = [];

  const addCleavedSpire = (
    ox: number,
    oz: number,
    rad: number,
    height: number,
    tiltX: number,
    tiltZ: number,
    subSeed: number
  ) => {
    const totalH = height + 4.2;
    const halfH = totalH * 0.5;
    const g = buildCleavedGraniteGeometry({
      rx: rad * 1.05,
      ry: halfH,
      rz: rad * 0.92,
      detail: 2,
      seed: subSeed,
      wedgeSlopeX: (rng() - 0.5) * 0.26,
      wedgeSlopeZ: (rng() - 0.5) * 0.26,
      planes: [
        // Sheer vertical-angled basalt cleavage column walls (6 angular fractured sides!)
        { nx: 0.95, ny: 0.30, nz: 0.08, d: rad * 0.72 },
        { nx: -0.92, ny: 0.34, nz: -0.18, d: rad * 0.70 },
        { nx: 0.16, ny: 0.26, nz: 0.95, d: rad * 0.68 },
        { nx: -0.22, ny: 0.28, nz: -0.93, d: rad * 0.68 },
        { nx: 0.64, ny: 0.42, nz: -0.64, d: rad * 0.66 },
        { nx: -0.62, ny: 0.38, nz: 0.68, d: rad * 0.66 },
        // Sharp tilted fractured peak slab
        { nx: (rng() - 0.5) * 0.55, ny: 0.88, nz: (rng() - 0.5) * 0.55, d: halfH * 0.78 },
        // Mid-elevation stepped cliff ledge notch
        { nx: Math.cos(subSeed) * 0.72, ny: 0.68, nz: Math.sin(subSeed) * 0.72, d: rad * 0.82 },
      ],
      mossThresholdY: halfH * 0.45,
      mossStrength: 0.68,
      wetBaseY: -halfH + 5.6,
      uvScale: 0.24,
    });

    // Shift into world elevation: bottom extends to y = -4.2, peak reaches y = height
    g.rotateX(tiltX);
    g.rotateZ(tiltZ);
    g.translate(ox, halfH - 4.2, oz);
    parts.push(g);
  };

  // Primary jagged splintered basalt spire
  addCleavedSpire(
    0,
    0,
    stack.radius * 0.76,
    stack.height,
    (rng() - 0.5) * 0.11,
    (rng() - 0.5) * 0.11,
    stack.seed * 7.1
  );

  // Secondary tall flanking crag pinnacle creating an unmistakable double-peak Breton sea-stack silhouette
  const peakAng = rng() * Math.PI * 2;
  addCleavedSpire(
    Math.cos(peakAng) * stack.radius * 0.48,
    Math.sin(peakAng) * stack.radius * 0.48,
    stack.radius * 0.56,
    stack.height * (0.64 + rng() * 0.16),
    Math.sin(peakAng) * 0.09,
    -Math.cos(peakAng) * 0.09,
    stack.seed * 13.7 + 4.2
  );

  // 4 Stepped tidal reef buttresses & jagged wave-cut ledges around the base
  for (let s = 0; s < 4; s++) {
    const a = peakAng + 1.1 + (s / 4) * Math.PI * 1.8 + (rng() - 0.5) * 0.35;
    const dist = stack.radius * (0.52 + rng() * 0.34);
    const shH = stack.height * (0.24 + rng() * 0.32);
    const shR = stack.radius * (0.42 + rng() * 0.24);
    addCleavedSpire(
      Math.cos(a) * dist,
      Math.sin(a) * dist,
      shR,
      shH,
      (rng() - 0.5) * 0.14,
      (rng() - 0.5) * 0.14,
      stack.seed * 19.3 + s * 5.9
    );
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildFoamRingGeometry(radius: number, seed: number): THREE.BufferGeometry {
  const geom = new THREE.RingGeometry(radius * 0.96, radius * 1.72, 28, 1);
  geom.rotateX(-Math.PI / 2);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const wobble =
      1 + Math.sin(a * 4 + seed * 3.1) * 0.17 + Math.cos(a * 7 - seed * 2.0) * 0.11;
    pos.setX(i, x * wobble);
    pos.setZ(i, z * wobble);
  }
  return geom;
}

// ============================================================================
// 8. ORGANIC DRY-STONE MURETS, BRETON CALVAIRE & BEACH SHIPWRECK
// ============================================================================

/**
 * Builds irregular hand-fitted Breton dry-stone boundary walls (murets) from varied
 * cleaved wedged fieldstones with moss cushions tucked in the joints (ZERO Lego cubes!).
 */
function buildDryStoneMuretsGeometry(): {
  wallStoneGeom: THREE.BufferGeometry;
  wallMossGeom: THREE.BufferGeometry;
} {
  const rng = createRng(7419);
  const stoneParts: THREE.BufferGeometry[] = [];
  const mossParts: THREE.BufferGeometry[] = [];

  // 4 distinct wedged irregular fieldstone archetypes
  const prototypes = [0, 1, 2, 3].map((idx) =>
    buildCleavedGraniteGeometry({
      rx: 0.36 + idx * 0.04,
      ry: 0.15 + (idx % 2) * 0.03,
      rz: 0.25 + ((idx + 1) % 2) * 0.04,
      detail: 2,
      seed: 310 + idx * 23,
      flatBottom: -0.14,
      flatTop: 0.13,
      autoPlaneCount: 8,
      mossThresholdY: 0.04,
      mossStrength: 0.55,
      uvScale: 0.9,
    })
  );

  const buildMuretRun = (
    waypoints: ReadonlyArray<[number, number]>,
    stoneSpacing: number
  ) => {
    for (let seg = 0; seg < waypoints.length - 1; seg++) {
      const [x0, z0] = waypoints[seg];
      const [x1, z1] = waypoints[seg + 1];
      const segLen = Math.hypot(x1 - x0, z1 - z0);
      const count = Math.max(3, Math.round(segLen / stoneSpacing));
      const wallYaw = Math.atan2(x1 - x0, z1 - z0);

      for (let i = 0; i < count; i++) {
        const u = i / Math.max(1, count - 1);
        const bx = x0 + (x1 - x0) * u + (rng() - 0.5) * 0.08;
        const bz = z0 + (z1 - z0) * u + (rng() - 0.5) * 0.08;
        const by = getTerrainHeight(bx, bz);

        // Natural weathered crumble gap near middle of wall with tumbled stones on ground
        const isCrumbleGap = i === Math.floor(count * 0.54);
        const courses = isCrumbleGap
          ? 1
          : i === 0 || i === count - 1
          ? 2
          : 2 + (rng() > 0.32 ? 1 : 0) + (rng() > 0.78 ? 1 : 0);

        let curY = by - 0.05;
        for (let c = 0; c < courses; c++) {
          // Stagger alternating dry-stone courses like real masonry!
          const courseShift = (c % 2 === 0 ? 0 : 0.45) * stoneSpacing;
          const sx = bx + Math.sin(wallYaw) * courseShift * 0.35 + (rng() - 0.5) * 0.09;
          const sz = bz + Math.cos(wallYaw) * courseShift * 0.35 + (rng() - 0.5) * 0.09;
          const syGround = getTerrainHeight(sx, sz);
          const courseY = Math.max(curY, syGround - 0.04) + 0.13;
          curY = courseY + 0.09;

          const proto = prototypes[Math.floor(rng() * prototypes.length)].clone();
          const scaleX = 0.78 + rng() * 0.52;
          const scaleY = 0.76 + rng() * 0.44;
          const scaleZ = 0.85 + rng() * 0.48;
          proto.scale(scaleX, scaleY, scaleZ);
          // Slight natural wedged tilt — never machine-flat
          proto.rotateX((rng() - 0.5) * 0.16);
          proto.rotateY(wallYaw + Math.PI * 0.5 + (rng() - 0.5) * 0.28);
          proto.rotateZ((rng() - 0.5) * 0.14);
          proto.translate(sx, courseY, sz);
          stoneParts.push(proto);

          // Tuck organic dark-olive moss cushions into dry-stone joints & coping stones!
          if ((c === courses - 1 && rng() > 0.36) || (c > 0 && rng() > 0.68)) {
            const mossPad = buildMossBlanketGeometry(
              0.38 + rng() * 0.24,
              0.26 + rng() * 0.16,
              0.08 + rng() * 0.05,
              0.08,
              i * 7 + c * 19 + seg * 31
            );
            mossPad.rotateY(wallYaw + (rng() - 0.5) * 0.5);
            mossPad.translate(sx + (rng() - 0.5) * 0.12, courseY + 0.11 * scaleY, sz + (rng() - 0.5) * 0.12);
            mossParts.push(mossPad);
          }
        }

        // Tumbled fallen wall stones scattered beside the crumble gap
        if (isCrumbleGap) {
          for (let f = 0; f < 3; f++) {
            const fx = bx + (rng() - 0.5) * 1.15;
            const fz = bz + (rng() - 0.5) * 1.15;
            const fy = getTerrainHeight(fx, fz) + 0.04;
            const fallen = prototypes[f % prototypes.length].clone();
            fallen.scale(0.68 + rng() * 0.36, 0.7 + rng() * 0.3, 0.72 + rng() * 0.32);
            fallen.rotateX((rng() - 0.5) * 0.5);
            fallen.rotateY(rng() * Math.PI * 2);
            fallen.rotateZ((rng() - 0.5) * 0.45);
            fallen.translate(fx, fy, fz);
            stoneParts.push(fallen);
          }
        }
      }
    }
  };

  // 1. Winding western hillside dry-stone muret bordering the path up toward the Dolmen & Menhir
  buildMuretRun(
    [
      [-18.0, 22.0],
      [-19.8, 19.8],
      [-21.4, 17.6],
      [-22.2, 15.8],
    ],
    0.62
  );

  // 2. Crumbling Chapel headland stone enclosure muret
  buildMuretRun(
    [
      [21.4, -13.6],
      [23.6, -14.6],
      [25.6, -15.8],
    ],
    0.64
  );

  const wallStoneGeom = mergeGeometries(stoneParts, false);
  const wallMossGeom = mergeGeometries(mossParts, false);

  prototypes.forEach((p) => p.dispose());
  stoneParts.forEach((p) => p.dispose());
  mossParts.forEach((p) => p.dispose());

  return { wallStoneGeom, wallMossGeom };
}

/**
 * Detailed Weathered 14th-Century Granite Breton Calvaire Wheel-Cross on stepped mossy plinth.
 */
const SculptedBretonCalvaire: React.FC<{ outlineMat: THREE.MeshBasicMaterial }> = ({ outlineMat }) => {
  const isCalvaireRead = useGameStore((s) => s.readSteles.includes('stele_calvaire'));
  const cy = useMemo(() => getTerrainHeight(CALVAIRE_POS.x, CALVAIRE_POS.z), []);
  const plaqueGlowMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const moteMeshRef = useRef<THREE.Mesh | null>(null);
  const haloMatRef = useRef<THREE.MeshBasicMaterial | null>(null);

  const {
    plinthGeom,
    crossGeom,
    mossGeom,
    plaqueGeom,
    stoneMat,
    darkTabletMat,
    mossMat,
    glyphTex,
    moteMat,
  } = useMemo(() => {
    const plinthParts: THREE.BufferGeometry[] = [];
    const mossParts: THREE.BufferGeometry[] = [];

    // 3-tier chiseled weathered granite stepped pedestal (irregular cleaved bevels!)
    const tiers: Array<{ rx: number; ry: number; rz: number; y: number; seed: number }> = [
      { rx: 0.78, ry: 0.24, rz: 0.78, y: 0.08, seed: 501 },
      { rx: 0.56, ry: 0.18, rz: 0.56, y: 0.36, seed: 509 },
      { rx: 0.34, ry: 0.16, rz: 0.34, y: 0.58, seed: 517 },
    ];
    for (const t of tiers) {
      const g = buildCleavedGraniteGeometry({
        rx: t.rx,
        ry: t.ry,
        rz: t.rz,
        detail: 2,
        seed: t.seed,
        planes: [
          { nx: 1, ny: 0.08, nz: 0, d: t.rx * 0.88 },
          { nx: -1, ny: 0.08, nz: 0, d: t.rx * 0.88 },
          { nx: 0, ny: 0.08, nz: 1, d: t.rz * 0.88 },
          { nx: 0, ny: 0.08, nz: -1, d: t.rz * 0.88 },
          { nx: 0, ny: 1, nz: 0, d: t.ry * 0.88 },
          { nx: 0, ny: -1, nz: 0, d: t.ry * 0.92 },
        ],
        mossThresholdY: t.ry * 0.35,
        mossStrength: 0.72,
        uvScale: 0.8,
      });
      g.translate(0, t.y, 0);
      plinthParts.push(g);

      // Draped moss cushions on stepped plinth ledges
      const mp = buildMossBlanketGeometry(t.rx * 1.4, t.rz * 1.4, 0.07, 0.11, t.seed + 3);
      mp.translate(0, t.y + t.ry * 0.82, 0);
      mossParts.push(mp);
    }

    // Sculpted weathered octagonal tapered shaft + Breton flared Celtic wheel-cross head
    const crossParts: THREE.BufferGeometry[] = [];

    // Tapered octagonal shaft with molded base & collar
    const shaft = new THREE.CylinderGeometry(0.105, 0.165, 2.02, 8, 4);
    shaft.translate(0, 1.64, 0);
    crossParts.push(shaft);

    const neckCollar = new THREE.CylinderGeometry(0.165, 0.13, 0.14, 8, 1);
    neckCollar.translate(0, 2.18, 0);
    crossParts.push(neckCollar);

    // Flared Breton cross horizontal arms (tapered outward toward flared cross ends)
    const armShape = new THREE.Shape();
    armShape.moveTo(-0.52, -0.11);
    armShape.lineTo(-0.18, -0.075);
    armShape.lineTo(0.18, -0.075);
    armShape.lineTo(0.52, -0.11);
    armShape.lineTo(0.54, 0.11);
    armShape.lineTo(0.18, 0.075);
    armShape.lineTo(-0.18, 0.075);
    armShape.lineTo(-0.54, 0.11);
    armShape.closePath();

    const horizArms = new THREE.ExtrudeGeometry(armShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 2,
    });
    horizArms.translate(0, 2.48, -0.07);
    crossParts.push(horizArms);

    // Upper finial vertical flared arm
    const topArm = new THREE.ExtrudeGeometry(armShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 2,
    });
    topArm.rotateZ(Math.PI / 2);
    topArm.scale(0.86, 0.72, 1);
    topArm.translate(0, 2.58, -0.07);
    crossParts.push(topArm);

    // Carved Celtic stone nimbus wheel connecting cross arms
    const wheel = new THREE.TorusGeometry(0.30, 0.052, 7, 18);
    wheel.translate(0, 2.48, 0);
    crossParts.push(wheel);

    // Central embossed granite medallion boss
    const boss = new THREE.CylinderGeometry(0.11, 0.12, 0.21, 8, 1);
    boss.rotateX(Math.PI / 2);
    boss.translate(0, 2.48, 0);
    crossParts.push(boss);

    const mergedPlinth = mergeGeometries(plinthParts, false);
    const mergedCross = mergeGeometries(crossParts, false);
    const mergedMoss = mergeGeometries(mossParts, false);

    // Tint the cross shaft & wheel-head with weathered granite vertical gradient
    const cPos = mergedCross.attributes.position;
    const cCol = mergedCross.attributes.color;
    const cBot = new THREE.Color('#5a635e');
    const cTop = new THREE.Color('#808780');
    const cLich = new THREE.Color('#6b7a62');
    const tmp = new THREE.Color();
    for (let i = 0; i < cPos.count; i++) {
      const hNorm = clamp((cPos.getY(i) - 0.6) / 2.4, 0, 1);
      tmp.copy(cBot).lerp(cTop, hNorm);
      if (hNorm > 0.72) tmp.lerp(cLich, (hNorm - 0.72) * 0.9);
      cCol.setXYZ(i, tmp.r, tmp.g, tmp.b);
    }

    plinthParts.forEach((p) => p.dispose());
    crossParts.forEach((p) => p.dispose());
    mossParts.forEach((p) => p.dispose());

    // Beveled dark-granite inscribed memorial tablet inlaid cleanly on front of Calvaire plinth
    const pGeom = buildCleavedGraniteGeometry({
      rx: 0.30,
      ry: 0.28,
      rz: 0.065,
      detail: 2,
      seed: 541,
      planes: [
        { nx: 0, ny: 0, nz: 1, d: 0.048 },
        { nx: 0, ny: 0, nz: -1, d: 0.052 },
        { nx: 1, ny: 0.14, nz: 0, d: 0.27 },
        { nx: -1, ny: 0.14, nz: 0, d: 0.27 },
        { nx: 0, ny: 1, nz: 0.1, d: 0.25 },
        { nx: 0, ny: -1, nz: 0, d: 0.25 },
      ],
      mossThresholdY: 0.15,
      mossStrength: 0.45,
      uvScale: 1.2,
    });

    return {
      plinthGeom: mergedPlinth,
      crossGeom: mergedCross,
      mossGeom: mergedMoss,
      plaqueGeom: pGeom,
      stoneMat: createBdToonMaterial('#ffffff', {
        vertexColors: true,
        textureKind: 'granite',
        textureRepeat: 2,
        rimColor: '#819092',
        rimStrength: 0.16,
      }),
      darkTabletMat: createBdToonMaterial('#3d4548', {
        textureKind: 'granite',
        textureRepeat: 1,
        rimColor: '#9ab0a8',
        rimStrength: 0.18,
      }),
      mossMat: new THREE.MeshToonMaterial({
        color: new THREE.Color('#ffffff'),
        map: createCrosshatchTexture(2),
        gradientMap: createToonGradientTexture(),
        vertexColors: true,
        fog: true,
      }),
      glyphTex: getLoreSteleGlyphTexture(),
      moteMat: new THREE.MeshBasicMaterial({
        color: '#f2d98c',
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    };
  }, []);

  useEffect(() => {
    return () => {
      plinthGeom.dispose();
      crossGeom.dispose();
      mossGeom.dispose();
      plaqueGeom.dispose();
      stoneMat.dispose();
      darkTabletMat.dispose();
      mossMat.dispose();
      moteMat.dispose();
    };
  }, [plinthGeom, crossGeom, mossGeom, plaqueGeom, stoneMat, darkTabletMat, mossMat, moteMat]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + 1.1);

    if (plaqueGlowMatRef.current) {
      plaqueGlowMatRef.current.emissiveIntensity = isCalvaireRead
        ? 0.24 + pulse * 0.08
        : 1.05 + pulse * 0.48;
      plaqueGlowMatRef.current.opacity = isCalvaireRead ? 0.62 : 0.96;
    }

    if (moteMeshRef.current) {
      const mScale = isCalvaireRead ? 0.022 : 0.052 + pulse * 0.016;
      moteMeshRef.current.position.set(
        Math.sin(t * 1.1) * 0.06,
        0.92 + Math.sin(t * 2.1 + 0.5) * 0.08,
        0.66 + Math.cos(t * 1.3) * 0.04
      );
      moteMeshRef.current.rotation.y = t * 1.6;
      moteMeshRef.current.rotation.z = t * 0.9;
      moteMeshRef.current.scale.setScalar(mScale);
      moteMat.opacity = isCalvaireRead ? 0.2 : 0.72 + pulse * 0.22;
    }

    if (haloMatRef.current) {
      haloMatRef.current.opacity = isCalvaireRead ? 0.08 : 0.26 + pulse * 0.14;
    }
  });

  return (
    <group position={[CALVAIRE_POS.x, cy - 0.14, CALVAIRE_POS.z]} rotation={[0.04, 0.74, -0.05]}>
      <mesh geometry={plinthGeom} material={stoneMat} castShadow receiveShadow />
      <mesh geometry={mossGeom} material={mossMat} receiveShadow />
      <mesh geometry={crossGeom} material={stoneMat} castShadow receiveShadow />
      <mesh geometry={crossGeom} material={outlineMat} scale={[1.032, 1.008, 1.032]} />

      {/* V6 Lore Stele (stele_calvaire): inlaid inscribed Breton rune tablet seated at plinth base */}
      <group position={[0, 0.34, 0.72]} rotation={[-0.24, 0, 0]}>
        <mesh geometry={plaqueGeom} material={darkTabletMat} castShadow receiveShadow />
        <mesh position={[0, 0.01, 0.056]}>
          <planeGeometry args={[0.38, 0.46]} />
          <meshStandardMaterial
            ref={plaqueGlowMatRef}
            map={glyphTex}
            emissiveMap={glyphTex}
            color="#e9cf8a"
            emissive="#c9a85a"
            emissiveIntensity={1.25}
            transparent
            opacity={0.96}
            alphaTest={0.08}
            depthWrite={false}
            roughness={0.48}
          />
        </mesh>
      </group>

      {/* Gentle floating discovery mote & soft rune halo (dims softly once read) */}
      <mesh ref={moteMeshRef} position={[0, 0.92, 0.66]} material={moteMat}>
        <octahedronGeometry args={[1, 0]} />
      </mesh>
      <mesh position={[0, 0.18, 0.78]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.26, 0.42, 20]} />
        <meshBasicMaterial
          ref={haloMatRef}
          color="#a8dfd4"
          transparent
          opacity={0.32}
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
};

/**
 * Half-Buried Curved Oak Shipwreck Ribs, Broken Keel, Strakes & Iron-Hooped Barrel
 * resting in the damp pebble shingle of the southern cove beach.
 */
const CoveBeachShipwreck: React.FC = () => {
  const by = useMemo(() => getTerrainHeight(SHIPWRECK_POS.x, SHIPWRECK_POS.z), []);

  const { ribsGeom, woodMat, darkWoodMat, ironMat, ropeMat } = useMemo(() => {
    const ribParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 7; i++) {
      const zOff = (i - 3) * 0.54;
      const spread = 1.12 - Math.abs(i - 3) * 0.12;
      const h = 1.24 - Math.abs(i - 3) * 0.13;
      for (const side of [-1, 1]) {
        const broken =
          i === 1 && side === 1
            ? 0.52
            : i === 4 && side === -1
            ? 0.64
            : i === 5 && side === 1
            ? 0.44
            : 1.0;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, -0.22, zOff),
          new THREE.Vector3(side * spread * 0.68, 0.28 * broken, zOff + side * 0.04),
          new THREE.Vector3(side * spread * 1.04, h * broken, zOff + side * 0.12),
        ]);
        ribParts.push(
          buildTaperedBranchGeometry(curve, 8, 0.082, 0.048, 6, {
            gnarlAmp: 0.06,
            seed: i * 11 + side * 3,
            baseMoss: 0.25,
          })
        );
      }
    }

    const mergedRibs = mergeGeometries(ribParts, false);
    ribParts.forEach((p) => p.dispose());

    const woodTex = createWeatheredWoodTexture([1, 2]);
    return {
      ribsGeom: mergedRibs,
      woodMat: new THREE.MeshToonMaterial({
        color: new THREE.Color('#6a5644'),
        map: woodTex,
        bumpMap: woodTex,
        bumpScale: 0.055,
        gradientMap: createToonGradientTexture(),
        vertexColors: true,
        fog: true,
      }),
      darkWoodMat: createBdToonMaterial('#3d3126', { textureKind: 'wood', textureRepeat: 2 }),
      ironMat: createBdToonMaterial('#23292d', { rimColor: '#69787e', rimStrength: 0.14 }),
      ropeMat: createBdToonMaterial('#7a6c52', { textureKind: 'hatch', textureRepeat: 2 }),
    };
  }, []);

  useEffect(() => {
    return () => {
      ribsGeom.dispose();
      woodMat.dispose();
      darkWoodMat.dispose();
      ironMat.dispose();
      ropeMat.dispose();
    };
  }, [ribsGeom, woodMat, darkWoodMat, ironMat, ropeMat]);

  return (
    <group position={[SHIPWRECK_POS.x, by - 0.08, SHIPWRECK_POS.z]} rotation={[0.08, -0.68, -0.14]}>
      {/* Half-buried weathered oak keel timber */}
      <mesh position={[0, -0.05, 0]} material={darkWoodMat} castShadow receiveShadow>
        <boxGeometry args={[0.26, 0.28, 4.25]} />
      </mesh>
      {/* Tapered curved oak shipwreck ribs */}
      <mesh geometry={ribsGeom} material={woodMat} castShadow receiveShadow />
      {/* Broken overlapping side hull strakes clinging to the ribs */}
      <mesh position={[-0.96, 0.44, -0.25]} rotation={[0.05, 0.09, 0.34]} material={darkWoodMat} castShadow>
        <boxGeometry args={[0.08, 0.26, 2.55]} />
      </mesh>
      <mesh position={[-0.82, 0.18, 0.35]} rotation={[0.04, 0.05, 0.44]} material={darkWoodMat} castShadow>
        <boxGeometry args={[0.08, 0.24, 1.95]} />
      </mesh>
      {/* Washed-up weathered oak barrel with forged iron hoops */}
      <group position={[1.58, 0.24, 0.98]} rotation={[1.22, 0.42, 0.32]}>
        <mesh material={darkWoodMat} castShadow receiveShadow>
          <cylinderGeometry args={[0.25, 0.28, 0.72, 10]} />
        </mesh>
        {[-0.24, -0.08, 0.08, 0.24].map((hy, hi) => (
          <mesh key={hi} position={[0, hy, 0]} rotation={[Math.PI / 2, 0, 0]} material={ironMat}>
            <torusGeometry args={[0.276 - Math.abs(hy) * 0.05, 0.017, 5, 14]} />
          </mesh>
        ))}
      </group>
      {/* Coiled wet hemp mooring rope */}
      <mesh position={[1.28, 0.08, -0.88]} rotation={[Math.PI / 2, 0, 0]} material={ropeMat}>
        <torusGeometry args={[0.3, 0.055, 6, 16]} />
      </mesh>
      <mesh position={[1.28, 0.14, -0.88]} rotation={[Math.PI / 2, 0, 0.5]} material={ropeMat}>
        <torusGeometry args={[0.21, 0.048, 6, 14]} />
      </mesh>
    </group>
  );
};

/**
 * V6 Discoverable Weathered Breton Lore Steles (`stele_shipwreck` & `stele_menhir`,
 * complementing `stele_calvaire` inlaid at the base of the Calvaire plinth).
 * Sculpted planar-cleaved mossy offering stones & maritime cairn memorials with glowing
 * pale-gold/cyan carved Breton glyphs & gentle floating discovery motes that dim once read.
 */
const BretonLoreSteles: React.FC<{ outlineMat: THREE.MeshBasicMaterial }> = ({ outlineMat }) => {
  const readSteles = useGameStore((s) => s.readSteles);

  const glyphMatRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const moteRefs = useRef<Array<THREE.Mesh | null>>([]);
  const haloMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);

  const standaloneSteles = useMemo(
    () =>
      LORE_STELES.filter(
        (st) => st.id === 'stele_shipwreck' || st.id === 'stele_menhir'
      ),
    []
  );

  const {
    steleItems,
    stoneMat,
    mossMat,
    woodMat,
    ironMat,
    glyphTex,
    moteMats,
  } = useMemo(() => {
    const items = standaloneSteles.map((st, idx) => {
      const groundY = getTerrainHeight(st.x, st.z);
      const isShipwreck = st.id === 'stele_shipwreck';

      // Cleaved angular standing memorial slab / offering stone
      const slabGeom = isShipwreck
        ? buildCleavedGraniteGeometry({
            rx: 0.42,
            ry: 0.68,
            rz: 0.22,
            detail: 2,
            seed: 811,
            flatBottom: -0.64,
            planes: [
              { nx: 0, ny: 0.06, nz: 1, d: 0.15 }, // Flat cleaved front inscribed face
              { nx: 0, ny: 0.12, nz: -1, d: 0.18 },
              { nx: 0.96, ny: 0.24, nz: 0.08, d: 0.36 },
              { nx: -0.95, ny: 0.26, nz: -0.06, d: 0.35 },
              { nx: 0.24, ny: 0.96, nz: 0.06, d: 0.58 }, // Weathered angled crown
              { nx: -0.36, ny: 0.90, nz: 0.12, d: 0.56 },
            ],
            mossThresholdY: 0.22,
            mossStrength: 0.78,
            uvScale: 0.95,
          })
        : buildCleavedGraniteGeometry({
            // Low compact ancient Celtic offering-stone stele beside the Menhir
            rx: 0.48,
            ry: 0.56,
            rz: 0.34,
            detail: 2,
            seed: 829,
            flatBottom: -0.52,
            planes: [
              { nx: 0, ny: 0.24, nz: 0.97, d: 0.24 }, // Slightly tilted readable carved front face
              { nx: 0, ny: 0.14, nz: -0.99, d: 0.28 },
              { nx: 0.94, ny: 0.28, nz: 0.12, d: 0.42 },
              { nx: -0.94, ny: 0.28, nz: -0.10, d: 0.42 },
              { nx: 0.05, ny: 1.0, nz: 0.06, d: 0.46 }, // Flat carved offering altar top
            ],
            mossThresholdY: 0.18,
            mossStrength: 0.84,
            uvScale: 0.9,
          });

      // Clustered mossy cairn / offering base stones grounding the stele firmly on any slope
      const baseParts: THREE.BufferGeometry[] = [];
      const cairnCoords: Array<[number, number, number, number, number, number]> = isShipwreck
        ? [
            [-0.36, 0.04, 0.18, 0.28, 0.18, 0.24],
            [0.38, 0.06, 0.14, 0.30, 0.20, 0.26],
            [0.04, 0.02, -0.26, 0.34, 0.19, 0.25],
          ]
        : [
            [0.0, 0.06, 0.0, 0.62, 0.16, 0.48],
            [-0.46, 0.04, 0.22, 0.22, 0.14, 0.20],
            [0.44, 0.05, 0.18, 0.24, 0.15, 0.22],
          ];
      cairnCoords.forEach(([bx, by, bz, rx, ry, rz], ci) => {
        const bg = buildCleavedGraniteGeometry({
          rx,
          ry,
          rz,
          detail: 2,
          seed: 850 + idx * 31 + ci * 13,
          flatBottom: -ry * 0.8,
          autoPlaneCount: 7,
          mossThresholdY: ry * 0.15,
          mossStrength: 0.7,
          uvScale: 1.0,
        });
        bg.rotateY(ci * 1.15);
        bg.translate(bx, by, bz);
        baseParts.push(bg);
      });
      const baseGeom = mergeGeometries(baseParts, false);
      baseParts.forEach((p) => p.dispose());

      const mossCapGeom = buildMossBlanketGeometry(
        isShipwreck ? 0.68 : 0.78,
        isShipwreck ? 0.36 : 0.56,
        0.09,
        0.16,
        880 + idx * 17
      );

      // Face naturally toward player approach / coastal trail
      const facingYaw = isShipwreck ? -2.25 : 0.62;

      return {
        def: st,
        isShipwreck,
        y: groundY - 0.1,
        yaw: facingYaw,
        slabGeom,
        baseGeom,
        mossCapGeom,
        phase: idx * 2.1 + 0.6,
      };
    });

    const sMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'granite',
      textureRepeat: 2,
      rimColor: '#90ada6',
      rimStrength: 0.2,
    });
    const mMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#ffffff'),
      map: createCrosshatchTexture(2),
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });
    const wMat = createBdToonMaterial('#47392c', { textureKind: 'wood', textureRepeat: 1 });
    const iMat = createBdToonMaterial('#22282c', { rimColor: '#76888e', rimStrength: 0.16 });
    const mMats = items.map(
      () =>
        new THREE.MeshBasicMaterial({
          color: '#f2d98c',
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
    );

    return {
      steleItems: items,
      stoneMat: sMat,
      mossMat: mMat,
      woodMat: wMat,
      ironMat: iMat,
      glyphTex: getLoreSteleGlyphTexture(),
      moteMats: mMats,
    };
  }, [standaloneSteles]);

  useEffect(() => {
    return () => {
      steleItems.forEach((it) => {
        it.slabGeom.dispose();
        it.baseGeom.dispose();
        it.mossCapGeom.dispose();
      });
      stoneMat.dispose();
      mossMat.dispose();
      woodMat.dispose();
      ironMat.dispose();
      moteMats.forEach((m) => m.dispose());
    };
  }, [steleItems, stoneMat, mossMat, woodMat, ironMat, moteMats]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    for (let i = 0; i < steleItems.length; i++) {
      const it = steleItems[i];
      const isRead = readSteles.includes(it.def.id);
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.35 + it.phase);

      const gMat = glyphMatRefs.current[i];
      if (gMat) {
        gMat.emissiveIntensity = isRead ? 0.24 + pulse * 0.08 : 1.08 + pulse * 0.52;
        gMat.opacity = isRead ? 0.6 : 0.96;
      }

      const mote = moteRefs.current[i];
      if (mote) {
        const baseH = it.isShipwreck ? 1.54 : 1.38;
        const mScale = isRead ? 0.022 : 0.056 + pulse * 0.018;
        mote.position.set(
          Math.sin(t * 1.25 + it.phase) * 0.12,
          baseH + Math.sin(t * 2.0 + it.phase) * 0.1,
          0.16 + Math.cos(t * 1.15 + it.phase) * 0.08
        );
        mote.rotation.y = t * 1.5 + it.phase;
        mote.rotation.x = t * 0.8;
        mote.scale.setScalar(mScale);
        moteMats[i].opacity = isRead ? 0.2 : 0.74 + pulse * 0.22;
      }

      const hMat = haloMatRefs.current[i];
      if (hMat) {
        hMat.opacity = isRead ? 0.07 : 0.26 + pulse * 0.14;
      }
    }
  });

  return (
    <group>
      {steleItems.map((it, idx) => (
        <group key={it.def.id} position={[it.def.x, it.y, it.def.z]} rotation={[0, it.yaw, 0]}>
          {/* Mossy cairn / offering base */}
          <mesh geometry={it.baseGeom} material={stoneMat} castShadow receiveShadow />

          {/* Main planar-cleaved granite memorial stele / offering stone */}
          <group position={[0, it.isShipwreck ? 0.64 : 0.56, 0]}>
            <mesh geometry={it.slabGeom} material={stoneMat} castShadow receiveShadow />
            <mesh geometry={it.slabGeom} material={outlineMat} scale={[1.028, 1.016, 1.028]} />
            <mesh
              position={[0, it.isShipwreck ? 0.56 : 0.46, -0.02]}
              geometry={it.mossCapGeom}
              material={mossMat}
              receiveShadow
            />

            {/* Luminous carved Breton inscription tablet face */}
            <mesh
              position={[0, 0.02, it.isShipwreck ? 0.168 : 0.258]}
              rotation={[it.isShipwreck ? -0.05 : -0.22, 0, 0]}
            >
              <planeGeometry args={it.isShipwreck ? [0.44, 0.84] : [0.50, 0.68]} />
              <meshStandardMaterial
                ref={(el) => {
                  glyphMatRefs.current[idx] = el;
                }}
                map={glyphTex}
                emissiveMap={glyphTex}
                color="#ecd38d"
                emissive="#c9a85c"
                emissiveIntensity={1.3}
                transparent
                opacity={0.96}
                alphaTest={0.08}
                depthWrite={false}
                roughness={0.46}
              />
            </mesh>
          </group>

          {/* Maritime driftwood post & iron mooring ring flanking the shipwreck stele */}
          {it.isShipwreck && (
            <group position={[-0.48, 0.52, -0.16]} rotation={[0.14, 0.3, -0.22]}>
              <mesh material={woodMat} castShadow receiveShadow>
                <cylinderGeometry args={[0.065, 0.09, 1.28, 7]} />
              </mesh>
              <mesh position={[0.07, 0.24, 0.05]} rotation={[0, Math.PI / 2, 0]} material={ironMat}>
                <torusGeometry args={[0.095, 0.018, 6, 12]} />
              </mesh>
            </group>
          )}

          {/* Gentle floating discovery mote & soft ground rune halo (dims softly once read) */}
          <mesh
            ref={(el) => {
              moteRefs.current[idx] = el;
            }}
            position={[0, it.isShipwreck ? 1.54 : 1.38, 0.16]}
            material={moteMats[idx]}
          >
            <octahedronGeometry args={[1, 0]} />
          </mesh>
          <mesh position={[0, 0.16, 0.12]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.52, 0.72, 24]} />
            <meshBasicMaterial
              ref={(el) => {
                haloMatRefs.current[idx] = el;
              }}
              color="#9be0d4"
              transparent
              opacity={0.3}
              side={THREE.DoubleSide}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
};

// ============================================================================
// 9. MAIN EXPORTED COMPONENT: CrozonFloraAndRocks
// ============================================================================

interface FloraTransform {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rx: number;
  ry: number;
  rz: number;
  tint: THREE.Color;
}

export const CrozonFloraAndRocks: React.FC = () => {
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const windTimeUniformRef = useRef<{ value: number }>({ value: 0 });

  const grassInstRef = useRef<THREE.InstancedMesh>(null);
  const fernInstRef = useRef<THREE.InstancedMesh>(null);
  const heatherInstRef = useRef<THREE.InstancedMesh>(null);
  const boulderInstRef = useRef<THREE.InstancedMesh>(null);
  const flagstoneInstRef = useRef<THREE.InstancedMesh>(null);

  const foamRingRefs = useRef<Array<THREE.Mesh | null>>([]);
  const sprayPlumeARefs = useRef<Array<THREE.Mesh | null>>([]);
  const sprayPlumeBRefs = useRef<Array<THREE.Mesh | null>>([]);

  const {
    outlineMat,
    // Hero trees
    treeWoodGeom,
    oakFoliageGeom,
    pineFoliageGeom,
    treeBarkMat,
    oakFoliageMat,
    pineFoliageMat,
    // 1,400 GPU wind-rippling moorland botanicals
    grassGeom,
    fernGeom,
    heatherGeom,
    grassMat,
    fernMat,
    heatherMat,
    grassList,
    fernList,
    heatherList,
    // Cleaved boulders, flagstones & murets
    boulderGeom,
    flagstoneGeom,
    boulderMat,
    flagstoneMat,
    boulderList,
    flagstoneList,
    muretStoneGeom,
    muretMossGeom,
    muretMossMat,
    // Craggy tiered sea stacks + foam collars + spray plumes
    seaStackItems,
    seaStackMat,
    foamMat,
    sprayMat,
  } = useMemo(() => {
    const outline = createInkOutlineMaterial('#0b0f11');
    const barkTex = getGnarledBarkTexture();

    // 1. Build all 11 Gnarled Multi-Branch Breton Oaks & Coastal Pines
    const { woodGeom, oakFoliageGeom: oakG, pineFoliageGeom: pineG } = buildTreesFromSpecs(HERO_TREE_SPECS);

    const tBarkMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#c8c1b4'),
      map: barkTex,
      bumpMap: barkTex,
      bumpScale: 0.085,
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });
    const oakMat = createTreeFoliageWindMaterial(
      getOakCanopyCardTexture(),
      windTimeUniformRef.current,
      0.14,
      '#182215',
      'bd-oak-foliage-v5'
    );
    const pineMat = createTreeFoliageWindMaterial(
      getPineBoughCardTexture(),
      windTimeUniformRef.current,
      0.16,
      '#141f16',
      'bd-pine-foliage-v5'
    );

    // 2. Build Crossed-Card Ground Botanical Geometries & GPU Traveling-Wave Wind Materials
    const gGeom = buildCrossedBotanicalCardGeometry(3, 0.86, 0.64, 0.08, 0.14);
    const fGeom = buildCrossedBotanicalCardGeometry(4, 0.96, 0.72, 0.24, 0.26);
    const hGeom = buildCrossedBotanicalCardGeometry(3, 1.02, 0.58, 0.18, 0.16);

    const gMat = createGroundFloraWindMaterial(
      getMoorGrassCardTexture(),
      windTimeUniformRef.current,
      0.24,
      0.64,
      '#182012',
      'bd-moor-grass-v5'
    );
    const fMat = createGroundFloraWindMaterial(
      getFernFrondCardTexture(),
      windTimeUniformRef.current,
      0.18,
      0.72,
      '#151e13',
      'bd-coastal-fern-v5'
    );
    const hMat = createGroundFloraWindMaterial(
      getHeatherGorseCardTexture(),
      windTimeUniformRef.current,
      0.12,
      0.58,
      '#1c181a',
      'bd-heather-gorse-v5'
    );

    // 3. Scatter ~1,400 grounded botanical tufts (~750 grass, ~300 ferns, ~350 heather/gorse)
    const rng = createRng(52026);
    const grassArr: FloraTransform[] = [];
    const fernArr: FloraTransform[] = [];
    const heatherArr: FloraTransform[] = [];

    const isPierBlocked = (x: number, z: number, pad: number) => {
      for (const p of PIERS) {
        if (
          x >= p.minX - pad &&
          x <= p.maxX + pad &&
          z >= p.minZ - pad &&
          z <= p.maxZ + pad
        ) {
          return true;
        }
      }
      return false;
    };

    const isFloraBlocked = (x: number, z: number, allowBattleRim = false) => {
      if (Math.hypot(x - WORLD_LANDMARKS.playerSpawn.x, z - WORLD_LANDMARKS.playerSpawn.z) < 1.8)
        return true;
      if (Math.hypot(x - WORLD_LANDMARKS.menhir.x, z - WORLD_LANDMARKS.menhir.z) < 2.2)
        return true;
      if (Math.hypot(x - WORLD_LANDMARKS.spectralBreach.x, z - WORLD_LANDMARKS.spectralBreach.z) < 2.2)
        return true;
      if (Math.hypot(x - WORLD_LANDMARKS.chapelCenter.x, z - WORLD_LANDMARKS.chapelCenter.z) < 5.7)
        return true;
      if (Math.hypot(x - WORLD_LANDMARKS.yannPos.x, z - WORLD_LANDMARKS.yannPos.z) < 2.4)
        return true;
      if (Math.hypot(x - SHIPWRECK_POS.x, z - SHIPWRECK_POS.z) < 2.6) return true;
      if (Math.hypot(x - CALVAIRE_POS.x, z - CALVAIRE_POS.z) < 1.35) return true;
      for (let i = 0; i < LORE_STELES.length; i++) {
        const st = LORE_STELES[i];
        if (Math.hypot(x - st.x, z - st.z) < 1.35) return true;
      }
      // Keep both battle corridors clean & unobstructed for hero/wraiths/camera
      const bPad = allowBattleRim ? 3.5 : 4.2;
      if (Math.hypot(x - BATTLE_STAGE_MENHIR.x, z - BATTLE_STAGE_MENHIR.z) < bPad) return true;
      if (Math.hypot(x - BATTLE_STAGE_DOLMEN.x, z - BATTLE_STAGE_DOLMEN.z) < bPad) return true;
      // Keep center dirt footpath cleanly readable
      if (getDistanceToTrail(x, z) < 1.05) return true;
      if (isPierBlocked(x, z, 1.35)) return true;
      return false;
    };

    // Helper: compute subtle terrain tilt so tufts seat naturally on slopes without floating
    const makeFloraItem = (
      x: number,
      y: number,
      z: number,
      scale: number,
      hMult: number,
      tint: THREE.Color
    ): FloraTransform => {
      const gx = getTerrainHeight(x + 0.35, z) - getTerrainHeight(x - 0.35, z);
      const gz = getTerrainHeight(x, z + 0.35) - getTerrainHeight(x, z - 0.35);
      return {
        x,
        y: y - 0.07,
        z,
        sx: scale * (0.9 + rng() * 0.32),
        sy: scale * hMult * (0.82 + rng() * 0.38),
        sz: scale * (0.9 + rng() * 0.32),
        rx: clamp(Math.atan2(gz, 0.7) * 0.45, -0.32, 0.32),
        ry: rng() * Math.PI * 2,
        rz: clamp(-Math.atan2(gx, 0.7) * 0.45, -0.32, 0.32),
        tint,
      };
    };

    // 3A. Focused lush botanical fringes right along trail margins, Dolmen clearing, & Menhir bluff
    // (~220 grass + ~145 bracken ferns around Dolmen, trees & murets!)
    for (let attempt = 0; attempt < 900 && grassArr.length < 230; attempt++) {
      const segIdx = Math.floor(rng() * (TRAIL_POINTS.length - 1));
      const [ax, az] = TRAIL_POINTS[segIdx];
      const [bx, bz] = TRAIL_POINTS[segIdx + 1];
      const u = rng();
      const perpLen = Math.hypot(bx - ax, bz - az) || 1;
      const px = -(bz - az) / perpLen;
      const pz = (bx - ax) / perpLen;
      const side = rng() > 0.5 ? 1 : -1;
      const dist = 1.18 + rng() * 3.8;
      const x = ax + (bx - ax) * u + px * side * dist + (rng() - 0.5) * 0.9;
      const z = az + (bz - az) * u + pz * side * dist + (rng() - 0.5) * 0.9;
      if (isFloraBlocked(x, z, true)) continue;
      const y = getTerrainHeight(x, z);
      if (y < 1.55 || y > 12.0) continue;
      if (getTerrainSlope(x, z) > 1.18) continue;

      const tint = new THREE.Color().setRGB(
        0.88 + rng() * 0.22,
        0.92 + rng() * 0.18,
        0.84 + rng() * 0.2
      );
      grassArr.push(makeFloraItem(x, y, z, 0.74 + rng() * 0.56, 0.92, tint));
    }

    // Ferns clustered around the Dolmen, hero tree roots, and western muret!
    const fernAnchors: Array<{ x: number; z: number; minR: number; maxR: number; count: number }> = [
      { x: WORLD_LANDMARKS.spectralBreach.x, z: WORLD_LANDMARKS.spectralBreach.z, minR: 2.35, maxR: 6.2, count: 52 },
      { x: -19.6, z: 16.8, minR: 1.1, maxR: 4.5, count: 24 },
      { x: -16.8, z: 10.8, minR: 1.1, maxR: 4.2, count: 22 },
      { x: -12.6, z: 14.0, minR: 1.0, maxR: 3.4, count: 16 },
      { x: -20.0, z: 19.2, minR: 0.9, maxR: 3.8, count: 24 }, // Along western dry-stone muret
      { x: WORLD_LANDMARKS.menhir.x, z: WORLD_LANDMARKS.menhir.z, minR: 2.4, maxR: 5.8, count: 24 },
      { x: 23.0, z: -18.5, minR: 4.6, maxR: 9.2, count: 24 }, // Chapel islet mossy ledges
    ];
    for (const fa of fernAnchors) {
      let placed = 0;
      for (let attempt = 0; attempt < fa.count * 6 && placed < fa.count; attempt++) {
        const a = rng() * Math.PI * 2;
        const r = fa.minR + Math.sqrt(rng()) * (fa.maxR - fa.minR);
        const x = fa.x + Math.cos(a) * r;
        const z = fa.z + Math.sin(a) * r;
        if (isFloraBlocked(x, z, false)) continue;
        const y = getTerrainHeight(x, z);
        if (y < 1.65 || y > 12.2) continue;
        if (getTerrainSlope(x, z) > 1.2) continue;
        const tint = new THREE.Color().setRGB(
          0.86 + rng() * 0.22,
          0.92 + rng() * 0.18,
          0.84 + rng() * 0.18
        );
        fernArr.push(makeFloraItem(x, y, z, 0.72 + rng() * 0.52, 0.94, tint));
        placed++;
      }
    }

    // 3B. Broad organic moorland carpet across playable headlands, cliff crests, Menhir ridge & Chapel Islet
    // Target totals: ~750 grass, ~300 ferns, ~350 heather/gorse = ~1,400 GPU wind-animated tufts!
    const targetGrass = 750;
    const targetFerns = 300;
    const targetHeather = 350;

    for (
      let attempt = 0;
      attempt < 9500 &&
      (grassArr.length < targetGrass ||
        fernArr.length < targetFerns ||
        heatherArr.length < targetHeather);
      attempt++
    ) {
      // Weighted sampling biased toward visible playable headland & Chapel islet (with 25% outer cliff crests)
      let x: number;
      let z: number;
      const zoneRoll = rng();
      if (zoneRoll < 0.56) {
        // Main playable western headland, Dolmen & Menhir moorland
        x = -33 + rng() * 32;
        z = -1 + rng() * 31;
      } else if (zoneRoll < 0.76) {
        // Chapel Islet moorland
        x = 15 + rng() * 17;
        z = -28 + rng() * 17;
      } else {
        // Outer dramatic cliff crests (west, south, east)
        x = -42 + rng() * 84;
        z = -28 + rng() * 62;
      }

      if (isFloraBlocked(x, z, true)) continue;
      const y = getTerrainHeight(x, z);
      if (y < 1.55 || y > 14.5) continue;
      if (getTerrainSlope(x, z) > 1.22) continue;

      const patchField = smoothNoise(x * 0.14 + 4.2, z * 0.14 - 2.7);
      const heathField = smoothNoise(x * 0.11 - 9.1, z * 0.11 + 6.4);

      if (
        heatherArr.length < targetHeather &&
        y >= 1.9 &&
        heathField > 0.54 &&
        rng() < 0.58
      ) {
        // Organic wild heather/gorse drift tinting (dusty mauve-bias vs dusty ochre-bias)
        const warmGorse = smoothNoise(x * 0.22, z * 0.22) > 0.52;
        const tint = warmGorse
          ? new THREE.Color().setRGB(1.04 + rng() * 0.1, 0.98 + rng() * 0.08, 0.86 + rng() * 0.08)
          : new THREE.Color().setRGB(0.96 + rng() * 0.1, 0.90 + rng() * 0.08, 0.98 + rng() * 0.1);
        heatherArr.push(makeFloraItem(x, y, z, 0.76 + rng() * 0.58, 0.92, tint));
      } else if (
        fernArr.length < targetFerns &&
        patchField < 0.44 &&
        y >= 1.85 &&
        rng() < 0.48
      ) {
        const tint = new THREE.Color().setRGB(
          0.86 + rng() * 0.2,
          0.92 + rng() * 0.18,
          0.84 + rng() * 0.18
        );
        fernArr.push(makeFloraItem(x, y, z, 0.70 + rng() * 0.52, 0.95, tint));
      } else if (grassArr.length < targetGrass) {
        const tint = new THREE.Color().setRGB(
          0.86 + rng() * 0.24,
          0.90 + rng() * 0.2,
          0.82 + rng() * 0.2
        );
        grassArr.push(makeFloraItem(x, y, z, 0.72 + rng() * 0.62, 0.94, tint));
      }
    }

    // Deterministic Fisher-Yates shuffle so scaling InstancedMesh.count via graphicsQuality
    // preserves even spatial coverage across trail margins, Dolmen, Menhir & Chapel Islet!
    const shuffleInPlace = (arr: FloraTransform[]) => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
    };
    shuffleInPlace(grassArr);
    shuffleInPlace(fernArr);
    shuffleInPlace(heatherArr);

    // 4. Cleaved Coastal Granite Outcrops / Boulders + Irregular Mossy Trail Flagstones
    const bGeom = buildCleavedGraniteGeometry({
      rx: 0.78,
      ry: 0.52,
      rz: 0.66,
      detail: 2,
      seed: 613,
      flatBottom: -0.34,
      autoPlaneCount: 9,
      mossThresholdY: 0.14,
      mossStrength: 0.74,
      uvScale: 0.65,
    });

    const flagGeom = buildCleavedGraniteGeometry({
      rx: 0.62,
      ry: 0.11,
      rz: 0.52,
      detail: 2,
      seed: 719,
      planes: [
        { nx: 0, ny: 1, nz: 0, d: 0.075 },
        { nx: 0, ny: -1, nz: 0, d: 0.08 },
        { nx: 0.92, ny: 0.35, nz: 0.15, d: 0.52 },
        { nx: -0.94, ny: 0.32, nz: -0.1, d: 0.50 },
        { nx: 0.14, ny: 0.34, nz: 0.93, d: 0.44 },
        { nx: -0.22, ny: 0.36, nz: -0.91, d: 0.42 },
        { nx: 0.68, ny: 0.32, nz: -0.66, d: 0.48 },
      ],
      mossThresholdY: 0.03,
      mossStrength: 0.38,
      uvScale: 0.85,
    });

    const boulderArr: FloraTransform[] = [];
    for (let i = 0; i < 340 && boulderArr.length < 115; i++) {
      const x = -38 + rng() * 76;
      const z = -30 + rng() * 62;
      if (isFloraBlocked(x, z, false)) continue;
      if (getDistanceToTrail(x, z) < 1.85) continue;
      const y = getTerrainHeight(x, z);
      if (y < -0.15 || y > 11.5) continue;
      const nearShoreOrCrest = y < 2.0 || y > 4.6;
      if (!nearShoreOrCrest && rng() > 0.28) continue;

      const s = 0.52 + rng() * 0.95;
      boulderArr.push({
        x,
        y: y + s * 0.06,
        z,
        sx: s * (1.05 + rng() * 0.52),
        sy: s * (0.62 + rng() * 0.42),
        sz: s * (0.95 + rng() * 0.46),
        rx: (rng() - 0.5) * 0.26,
        ry: rng() * Math.PI * 2,
        rz: (rng() - 0.5) * 0.26,
        tint: new THREE.Color().setRGB(
          0.9 + rng() * 0.18,
          0.9 + rng() * 0.18,
          0.9 + rng() * 0.18
        ),
      });
    }

    // Irregular mossy granite trail flagstones leading up the headland along TRAIL_POINTS
    const flagArr: FloraTransform[] = [];
    for (let seg = 0; seg < TRAIL_POINTS.length - 1; seg++) {
      const [ax, az] = TRAIL_POINTS[seg];
      const [bx, bz] = TRAIL_POINTS[seg + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(4, Math.round(segLen / 0.95));
      for (let k = 0; k < steps; k++) {
        const u = (k + 0.25 + rng() * 0.5) / steps;
        const fx = ax + (bx - ax) * u + (rng() - 0.5) * 0.85;
        const fz = az + (bz - az) * u + (rng() - 0.5) * 0.85;
        if (isPierBlocked(fx, fz, 0.5)) continue;
        const fy = getTerrainHeight(fx, fz);
        if (fy < 1.25) continue;
        const hx = getTerrainHeight(fx + 0.4, fz) - getTerrainHeight(fx - 0.4, fz);
        const hz = getTerrainHeight(fx, fz + 0.4) - getTerrainHeight(fx, fz - 0.4);
        flagArr.push({
          x: fx,
          y: fy + 0.015,
          z: fz,
          sx: 0.72 + rng() * 0.58,
          sy: 0.85 + rng() * 0.35,
          sz: 0.68 + rng() * 0.52,
          rx: Math.atan2(hz, 0.8),
          ry: rng() * Math.PI * 2,
          rz: -Math.atan2(hx, 0.8),
          tint: new THREE.Color().setRGB(
            0.92 + rng() * 0.16,
            0.93 + rng() * 0.14,
            0.90 + rng() * 0.14
          ),
        });
      }
    }

    // 5. Organic crumbling dry-stone murets
    const { wallStoneGeom, wallMossGeom } = buildDryStoneMuretsGeometry();

    // 6. Craggy multi-tiered Breton sea stacks + surf collars + crashing spray plumes
    const stackMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'granite',
      textureRepeat: [2, 3],
      rimColor: '#788c92',
      rimStrength: 0.17,
    });
    const fMatFoam = new THREE.MeshBasicMaterial({
      color: '#cfd9d6',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const spMat = createMistShaderMaterial(31.4, 0.36, '#c8d6d8');
    const stacks = SEA_STACKS.map((stack) => ({
      stack,
      geom: buildAngularBasaltSeaStack(stack),
      foamGeom: buildFoamRingGeometry(stack.radius, stack.seed),
    }));

    const graniteTex = createGraniteRockTexture(2);
    const bMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#ffffff'),
      map: graniteTex,
      bumpMap: graniteTex,
      bumpScale: 0.06,
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });
    const flMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'granite',
      textureRepeat: 1,
    });
    const mMossMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#ffffff'),
      map: createCrosshatchTexture(2),
      gradientMap: createToonGradientTexture(),
      vertexColors: true,
      fog: true,
    });

    return {
      outlineMat: outline,
      treeWoodGeom: woodGeom,
      oakFoliageGeom: oakG,
      pineFoliageGeom: pineG,
      treeBarkMat: tBarkMat,
      oakFoliageMat: oakMat,
      pineFoliageMat: pineMat,
      grassGeom: gGeom,
      fernGeom: fGeom,
      heatherGeom: hGeom,
      grassMat: gMat,
      fernMat: fMat,
      heatherMat: hMat,
      grassList: grassArr,
      fernList: fernArr,
      heatherList: heatherArr,
      boulderGeom: bGeom,
      flagstoneGeom: flagGeom,
      boulderMat: bMat,
      flagstoneMat: flMat,
      boulderList: boulderArr,
      flagstoneList: flagArr,
      muretStoneGeom: wallStoneGeom,
      muretMossGeom: wallMossGeom,
      muretMossMat: mMossMat,
      seaStackItems: stacks,
      seaStackMat: stackMat,
      foamMat: fMatFoam,
      sprayMat: spMat,
    };
  }, []);

  // Populate all InstancedMesh matrices & per-instance painterly tints once on mount
  useEffect(() => {
    const dummy = new THREE.Object3D();
    const populate = (mesh: THREE.InstancedMesh | null, list: FloraTransform[]) => {
      if (!mesh) return;
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, it.tint);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    populate(grassInstRef.current, grassList);
    populate(fernInstRef.current, fernList);
    populate(heatherInstRef.current, heatherList);
    populate(boulderInstRef.current, boulderList);
    populate(flagstoneInstRef.current, flagstoneList);
  }, [grassList, fernList, heatherList, boulderList, flagstoneList]);

  // V6 Graphics Quality Preset Scaling: adjust visible botanical carpet counts without rebuilding geometry
  useEffect(() => {
    const ratio = graphicsQuality === 'low' ? 0.35 : graphicsQuality === 'medium' ? 0.68 : 1.0;
    if (grassInstRef.current) {
      grassInstRef.current.count = Math.max(1, Math.round(grassList.length * ratio));
    }
    if (fernInstRef.current) {
      fernInstRef.current.count = Math.max(1, Math.round(fernList.length * ratio));
    }
    if (heatherInstRef.current) {
      heatherInstRef.current.count = Math.max(1, Math.round(heatherList.length * ratio));
    }
  }, [graphicsQuality, grassList.length, fernList.length, heatherList.length]);

  // Clean GPU resource disposal on unmount (excluding globally cached bdMaterials textures/outline)
  useEffect(() => {
    return () => {
      treeWoodGeom.dispose();
      oakFoliageGeom.dispose();
      pineFoliageGeom.dispose();
      treeBarkMat.dispose();
      oakFoliageMat.dispose();
      pineFoliageMat.dispose();
      grassGeom.dispose();
      fernGeom.dispose();
      heatherGeom.dispose();
      grassMat.dispose();
      fernMat.dispose();
      heatherMat.dispose();
      boulderGeom.dispose();
      flagstoneGeom.dispose();
      boulderMat.dispose();
      flagstoneMat.dispose();
      muretStoneGeom.dispose();
      muretMossGeom.dispose();
      muretMossMat.dispose();
      seaStackMat.dispose();
      foamMat.dispose();
      sprayMat.dispose();
      seaStackItems.forEach((item) => {
        item.geom.dispose();
        item.foamGeom.dispose();
      });
    };
  }, [
    treeWoodGeom,
    oakFoliageGeom,
    pineFoliageGeom,
    treeBarkMat,
    oakFoliageMat,
    pineFoliageMat,
    grassGeom,
    fernGeom,
    heatherGeom,
    grassMat,
    fernMat,
    heatherMat,
    boulderGeom,
    flagstoneGeom,
    boulderMat,
    flagstoneMat,
    muretStoneGeom,
    muretMossGeom,
    muretMossMat,
    seaStackItems,
    seaStackMat,
    foamMat,
    sprayMat,
  ]);

  // Zero-allocation 60fps wind wave & crashing sea-stack surf plume updates
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    windTimeUniformRef.current.value = t;
    sprayMat.uniforms.uTime.value = t * 1.45;

    for (let i = 0; i < seaStackItems.length; i++) {
      const st = seaStackItems[i].stack;
      const swell = getWaveHeight(st.x, st.z, t);

      const ring = foamRingRefs.current[i];
      if (ring) {
        ring.position.y = 0.08 + swell * 0.45;
        const pulse = 1.0 + Math.sin(t * 2.5 + st.seed * 2.0) * 0.075;
        ring.scale.set(pulse, 1, pulse);
      }

      const crashA = Math.sin(t * 1.85 + st.seed * 3.7) * 0.5 + 0.5;
      const plumeA = sprayPlumeARefs.current[i];
      if (plumeA) {
        plumeA.position.y = 1.15 + crashA * 1.75;
        const scA = 0.85 + crashA * 0.5;
        plumeA.scale.set(st.radius * 2.15 * scA, 3.0 * scA, 1);
      }

      const crashB = Math.sin(t * 2.25 + st.seed * 5.1 + 1.8) * 0.5 + 0.5;
      const plumeB = sprayPlumeBRefs.current[i];
      if (plumeB) {
        plumeB.position.y = 0.95 + crashB * 1.55;
        const scB = 0.78 + crashB * 0.48;
        plumeB.scale.set(st.radius * 1.95 * scB, 2.6 * scB, 1);
      }
    }
  });

  return (
    <group>
      {/* 1. 11 Wind-Twisted Gnarled Breton Oaks & Coastal Pines (Tapered Roots/Branches + Alpha-Cutout Wind-Flutter Canopies) */}
      <mesh geometry={treeWoodGeom} material={treeBarkMat} castShadow receiveShadow />
      <mesh geometry={oakFoliageGeom} material={oakFoliageMat} castShadow receiveShadow />
      <mesh geometry={pineFoliageGeom} material={pineFoliageMat} castShadow receiveShadow />

      {/* 2. ~1,400 GPU Wind-Rippling Coastal Moorland Botanical Tufts (Grass, Bracken Ferns, Heather & Gorse) */}
      {grassList.length > 0 && (
        <instancedMesh
          ref={grassInstRef}
          args={[grassGeom, grassMat, grassList.length]}
          receiveShadow
          frustumCulled={false}
        />
      )}
      {fernList.length > 0 && (
        <instancedMesh
          ref={fernInstRef}
          args={[fernGeom, fernMat, fernList.length]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      )}
      {heatherList.length > 0 && (
        <instancedMesh
          ref={heatherInstRef}
          args={[heatherGeom, heatherMat, heatherList.length]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      )}

      {/* 3. Chiseled Angular Coastal Granite Outcrops & Irregular Mossy Trail Flagstones */}
      {boulderList.length > 0 && (
        <instancedMesh
          ref={boulderInstRef}
          args={[boulderGeom, boulderMat, boulderList.length]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      )}
      {flagstoneList.length > 0 && (
        <instancedMesh
          ref={flagstoneInstRef}
          args={[flagstoneGeom, flagstoneMat, flagstoneList.length]}
          receiveShadow
          frustumCulled={false}
        />
      )}

      {/* 4. Monumental Sculpted Chiseled Breton Dolmen with Draped Moss, Gnarled Oak Roots & Celtic Runes */}
      <SculptedBretonDolmen outlineMat={outlineMat} />

      {/* 5. Craggy Multi-Tiered Breton Basalt/Granite Sea Stacks + Surf Collars + Rising Whitewater Spray Plumes */}
      {seaStackItems.map(({ stack, geom, foamGeom }, idx) => (
        <group key={idx} position={[stack.x, 0, stack.z]}>
          <mesh geometry={geom} material={seaStackMat} castShadow receiveShadow />
          <mesh geometry={geom} material={outlineMat} scale={[1.015, 1.008, 1.015]} />
          <mesh
            ref={(el) => {
              foamRingRefs.current[idx] = el;
            }}
            position={[0, 0.08, 0]}
            geometry={foamGeom}
            material={foamMat}
          />
          <mesh
            ref={(el) => {
              sprayPlumeARefs.current[idx] = el;
            }}
            position={[0, 1.4, stack.radius * 0.56]}
            rotation={[0, idx * 0.85, 0]}
            material={sprayMat}
            renderOrder={4}
          >
            <planeGeometry args={[1, 1]} />
          </mesh>
          <mesh
            ref={(el) => {
              sprayPlumeBRefs.current[idx] = el;
            }}
            position={[-stack.radius * 0.45, 1.2, -stack.radius * 0.32]}
            rotation={[0, idx * 0.85 + 1.35, 0]}
            material={sprayMat}
            renderOrder={4}
          >
            <planeGeometry args={[1, 1]} />
          </mesh>
        </group>
      ))}

      {/* 6. Organic Crumbling Dry-Stone Breton Murets (Wedged Irregular Fieldstones + Joint Moss) */}
      <mesh geometry={muretStoneGeom} material={boulderMat} castShadow receiveShadow />
      <mesh geometry={muretMossGeom} material={muretMossMat} receiveShadow />

      {/* 7. Detailed Weathered Granite Breton Calvaire Wheel-Cross on Stepped Mossy Plinth (+ inlaid stele_calvaire) */}
      <SculptedBretonCalvaire outlineMat={outlineMat} />

      {/* 8. Half-Buried Curved Oak Shipwreck Ribs, Broken Keel & Iron-Hooped Barrel on Pebble Cove Beach */}
      <CoveBeachShipwreck />

      {/* 9. V6 Discoverable Weathered Breton Lore Steles (stele_shipwreck & stele_menhir) */}
      <BretonLoreSteles outlineMat={outlineMat} />
    </group>
  );
};

export {
  mergeGeometries,
  getGnarledBarkTexture,
  getPineBoughCardTexture,
  getOakCanopyCardTexture,
  getMoorGrassCardTexture,
  getFernFrondCardTexture,
  getHeatherGorseCardTexture,
  getLoreSteleGlyphTexture,
  buildTaperedBranchGeometry,
  buildCleavedGraniteGeometry,
  buildTreesFromSpecs,
  buildCrossedBotanicalCardGeometry,
  buildMossBlanketGeometry,
  createTreeFoliageWindMaterial,
  createGroundFloraWindMaterial,
};
export type { HeroTreeSpec, FloraTransform };

export default CrozonFloraAndRocks;
