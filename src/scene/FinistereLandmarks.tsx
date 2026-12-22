import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  CAUSEWAYS,
  DISCOVERABLE_CALVAIRES,
  LORE_STELES,
  WORLD_LANDMARKS,
  YEUN_WATER_LEVEL,
  getTerrainHeight,
  type CausewayDef,
  type DiscoverableCalvaireDef,
  type LoreSteleDef,
} from '../config/crozonWorld';
import {
  BRASPARTS_BELL_PULL_LOCAL,
  BRASPARTS_CHAPEL_FACING_YAW,
  PEN_HIR_CROSS_POS,
  PEN_HIR_PARAPET_RUNS,
  ROCH_RUZ_CAIRN_POS,
  ROCH_RUZ_WALL_RUNS,
  YEUN_ISLET_RING_STONES,
} from '../config/worldColliders';
import {
  createBdToonMaterial,
  createInkOutlineMaterial,
  createMistShaderMaterial,
  createYeunBogWaterShaderMaterial,
} from '../engine/shaders/bdMaterials';
import { runtimeState, useGameStore } from '../state/gameStore';

// ============================================================================
// DETERMINISTIC PRNG, GEOMETRY MERGING & PROCEDURAL TEXTURES
// ============================================================================

function seededRng(seedInit: number): () => number {
  let s = (seedInit >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mergeGeoms(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = geoms.map((g) => (g.index ? g.toNonIndexed() : g.clone()));
  let totalVerts = 0;
  for (let i = 0; i < nonIndexed.length; i++) {
    totalVerts += nonIndexed[i].attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (let gi = 0; gi < nonIndexed.length; gi++) {
    const g = nonIndexed[gi];
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    const col = g.attributes.color;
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
    }

    offset += count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.computeBoundingSphere();
  return out;
}

function buildFacetedRockGeo(
  rx: number,
  ry: number,
  rz: number,
  detail: number,
  seed: number,
  lowHex: string,
  highHex: string,
  lichenHex: string,
  planeCount = 9,
  flatBottomY?: number
): THREE.BufferGeometry {
  const rng = seededRng(seed);
  const raw = new THREE.IcosahedronGeometry(1.0, detail);
  const geo = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();

  const planes: Array<{ nx: number; ny: number; nz: number; d: number }> = [];
  for (let i = 0; i < planeCount; i++) {
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(2 * rng() - 1);
    const nx = Math.sin(phi) * Math.cos(theta);
    const ny = Math.cos(phi) * 0.85;
    const nz = Math.sin(phi) * Math.sin(theta);
    const len = Math.hypot(nx, ny, nz) || 1;
    planes.push({
      nx: nx / len,
      ny: ny / len,
      nz: nz / len,
      d: 0.56 + rng() * 0.28,
    });
  }

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    for (let p = 0; p < planes.length; p++) {
      const pl = planes[p];
      const dot = x * pl.nx + y * pl.ny + z * pl.nz;
      if (dot > pl.d) {
        const push = dot - pl.d;
        x -= pl.nx * push * 0.94;
        y -= pl.ny * push * 0.94;
        z -= pl.nz * push * 0.94;
      }
    }
    let sy = y * ry;
    if (flatBottomY !== undefined && sy < flatBottomY) {
      sy = flatBottomY;
    }
    pos.setXYZ(i, x * rx, sy, z * rz);
  }
  geo.computeVertexNormals();

  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const cLow = new THREE.Color(lowHex);
  const cHigh = new THREE.Color(highHex);
  const cLichen = new THREE.Color(lichenHex);
  const cTmp = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const ny = norm.getY(i);
    const hT = Math.max(0, Math.min(1, (py + ry * 0.6) / (ry * 1.35)));
    cTmp.lerpColors(cLow, cHigh, hT);
    const mossMix = Math.max(0, Math.min(1, (ny - 0.56) * 2.1)) * Math.max(0, Math.min(1, hT));
    cTmp.lerp(cLichen, mossMix * 0.48);
    const grit = (rng() - 0.5) * 0.045;
    colors[i * 3 + 0] = Math.max(0, Math.min(1, cTmp.r + grit));
    colors[i * 3 + 1] = Math.max(0, Math.min(1, cTmp.g + grit));
    colors[i * 3 + 2] = Math.max(0, Math.min(1, cTmp.b + grit));
    uv.setXY(i, (px + pz) * 0.36, py * 0.42);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  return geo;
}

function buildDryStoneWallRunsGeo(
  runs: ReadonlyArray<ReadonlyArray<readonly [number, number]>>,
  height: number,
  thickness: number,
  skirtDepth: number,
  seed: number,
  lowHex: string,
  highHex: string,
  capHex: string
): THREE.BufferGeometry {
  const rng = seededRng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const cLow = new THREE.Color(lowHex);
  const cHigh = new THREE.Color(highHex);
  const cCap = new THREE.Color(capHex);
  const cTmp = new THREE.Color();

  const colorizeBlock = (geo: THREE.BufferGeometry, isCap: boolean, baseY: number, topY: number) => {
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const span = Math.max(0.05, topY - baseY);
    for (let v = 0; v < pos.count; v++) {
      const py = pos.getY(v);
      if (isCap) {
        cTmp.copy(cCap);
      } else {
        const t = Math.max(0, Math.min(1, (py - baseY) / span));
        cTmp.lerpColors(cLow, cHigh, t);
      }
      const j = (rng() - 0.5) * 0.05;
      colors[v * 3 + 0] = Math.max(0, Math.min(1, cTmp.r + j));
      colors[v * 3 + 1] = Math.max(0, Math.min(1, cTmp.g + j));
      colors[v * 3 + 2] = Math.max(0, Math.min(1, cTmp.b + j));
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  };

  for (let r = 0; r < runs.length; r++) {
    const pts = runs[r];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(bz - az, bx - ax);
      const steps = Math.max(2, Math.ceil(segLen / 1.35));

      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const tm = (t0 + t1) * 0.5;
        const cx = THREE.MathUtils.lerp(ax, bx, tm);
        const cz = THREE.MathUtils.lerp(az, bz, tm);
        const x0 = THREE.MathUtils.lerp(ax, bx, t0);
        const z0 = THREE.MathUtils.lerp(az, bz, t0);
        const x1 = THREE.MathUtils.lerp(ax, bx, t1);
        const z1 = THREE.MathUtils.lerp(az, bz, t1);
        const groundMid = Math.min(
          getTerrainHeight(x0, z0),
          getTerrainHeight(cx, cz),
          getTerrainHeight(x1, z1)
        );
        const groundMax = Math.max(
          getTerrainHeight(x0, z0),
          getTerrainHeight(cx, cz),
          getTerrainHeight(x1, z1)
        );
        const blockLen = segLen / steps + 0.14;
        const crumbled = height * (0.86 + rng() * 0.24);
        const topY = groundMax + crumbled;
        const botY = groundMid - skirtDepth;
        const totalH = Math.max(0.6, topY - botY);
        const thick = thickness * (0.9 + rng() * 0.18);

        const bodyRaw = new THREE.BoxGeometry(blockLen, totalH, thick, 2, 2, 1);
        const body = bodyRaw.index ? bodyRaw.toNonIndexed() : bodyRaw.clone();
        bodyRaw.dispose();
        const bPos = body.attributes.position;
        for (let v = 0; v < bPos.count; v++) {
          bPos.setXYZ(
            v,
            bPos.getX(v) + (rng() - 0.5) * 0.04,
            bPos.getY(v) + (rng() - 0.5) * 0.03,
            bPos.getZ(v) + (rng() - 0.5) * 0.05
          );
        }
        body.computeVertexNormals();
        colorizeBlock(body, false, -totalH * 0.5, totalH * 0.5);
        body.rotateY(-yaw);
        body.translate(cx, (botY + topY) * 0.5, cz);
        parts.push(body);

        // Weathered coping slate cap stone
        if (rng() > 0.15) {
          const capH = 0.14 + rng() * 0.07;
          const capRaw = new THREE.BoxGeometry(blockLen * 0.94, capH, thick + 0.1);
          const cap = capRaw.index ? capRaw.toNonIndexed() : capRaw.clone();
          capRaw.dispose();
          colorizeBlock(cap, true, -capH * 0.5, capH * 0.5);
          cap.rotateZ((rng() - 0.5) * 0.05);
          cap.rotateY(-yaw);
          cap.translate(cx, topY + capH * 0.4, cz);
          parts.push(cap);
        }
      }
    }
  }

  const merged = mergeGeoms(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Builds a terrain-hugging annular rune ring in a landmark's local coordinate frame
 * so glowing stele halos never clip into or tilt off steep slopes.
 */
function buildTerrainRingGeo(
  originX: number,
  originY: number,
  originZ: number,
  yaw: number,
  localOffsetZ: number,
  innerR: number,
  outerR: number,
  segments = 28,
  lift = 0.09
): THREE.BufferGeometry {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const positions = new Float32Array(segments * 6 * 3);
  const normals = new Float32Array(segments * 6 * 3);
  const uvs = new Float32Array(segments * 6 * 2);

  const sampleLocalY = (lx: number, lz: number): number => {
    const wx = originX + lx * cos + lz * sin;
    const wz = originZ - lx * sin + lz * cos;
    return getTerrainHeight(wx, wz) + lift - originY;
  };

  let pIdx = 0;
  let uIdx = 0;
  const writeVert = (x: number, y: number, z: number, u: number, v: number) => {
    positions[pIdx] = x;
    positions[pIdx + 1] = y;
    positions[pIdx + 2] = z;
    normals[pIdx] = 0;
    normals[pIdx + 1] = 1;
    normals[pIdx + 2] = 0;
    pIdx += 3;
    uvs[uIdx] = u;
    uvs[uIdx + 1] = v;
    uIdx += 2;
  };

  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const i0x = c0 * innerR;
    const i0z = localOffsetZ + s0 * innerR;
    const i0y = sampleLocalY(i0x, i0z);

    const o0x = c0 * outerR;
    const o0z = localOffsetZ + s0 * outerR;
    const o0y = sampleLocalY(o0x, o0z);

    const i1x = c1 * innerR;
    const i1z = localOffsetZ + s1 * innerR;
    const i1y = sampleLocalY(i1x, i1z);

    const o1x = c1 * outerR;
    const o1z = localOffsetZ + s1 * outerR;
    const o1y = sampleLocalY(o1x, o1z);

    const u0 = i / segments;
    const u1 = (i + 1) / segments;
    writeVert(i0x, i0y, i0z, u0, 0);
    writeVert(o0x, o0y, o0z, u0, 1);
    writeVert(o1x, o1y, o1z, u1, 1);
    writeVert(i0x, i0y, i0z, u0, 0);
    writeVert(o1x, o1y, o1z, u1, 1);
    writeVert(i1x, i1y, i1z, u1, 0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeBoundingSphere();
  return geo;
}

function paintVertexGradient(
  geo: THREE.BufferGeometry,
  lowHex: string,
  highHex: string
): void {
  const pos = geo.attributes.position;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(0.05, maxY - minY);
  const cLow = new THREE.Color(lowHex);
  const cHigh = new THREE.Color(highHex);
  const cTmp = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, (pos.getY(i) - minY) / span));
    cTmp.lerpColors(cLow, cHigh, t);
    colors[i * 3 + 0] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function buildUniformOutlineGeo(
  srcGeo: THREE.BufferGeometry,
  offset: number
): THREE.BufferGeometry {
  const out = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
  if (!out.attributes.normal) out.computeVertexNormals();
  const pos = out.attributes.position;
  const norm = out.attributes.normal;
  const acc = new Map<string, [number, number, number]>();

  const keyOf = (i: number) =>
    `${Math.round(pos.getX(i) * 500)}_${Math.round(pos.getY(i) * 500)}_${Math.round(pos.getZ(i) * 500)}`;

  for (let i = 0; i < pos.count; i++) {
    const k = keyOf(i);
    const cur = acc.get(k);
    if (cur) {
      cur[0] += norm.getX(i);
      cur[1] += norm.getY(i);
      cur[2] += norm.getZ(i);
    } else {
      acc.set(k, [norm.getX(i), norm.getY(i), norm.getZ(i)]);
    }
  }
  for (let i = 0; i < pos.count; i++) {
    const sum = acc.get(keyOf(i))!;
    const len = Math.hypot(sum[0], sum[1], sum[2]) || 1;
    pos.setXYZ(
      i,
      pos.getX(i) + (sum[0] / len) * offset,
      pos.getY(i) + (sum[1] / len) * offset,
      pos.getZ(i) + (sum[2] / len) * offset
    );
  }
  out.computeBoundingSphere();
  return out;
}

function buildSoftGlowTexture(): THREE.CanvasTexture | THREE.DataTexture {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    g.addColorStop(0.0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.24, 'rgba(255,255,255,0.58)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.16)');
    g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildLoreGlyphTexture(): THREE.CanvasTexture | THREE.DataTexture {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([150, 232, 224, 255]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const drawCarved = (fn: () => void, bright: boolean) => {
      ctx.save();
      ctx.translate(-2.5, -2.5);
      ctx.strokeStyle = 'rgba(8, 14, 16, 0.92)';
      ctx.lineWidth = 8.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      fn();
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = bright ? 'rgba(98, 226, 212, 0.42)' : 'rgba(88, 198, 188, 0.28)';
      ctx.lineWidth = 10.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      fn();
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = bright ? '#9bf2e7' : '#7ad6cc';
      ctx.lineWidth = 3.8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      fn();
      ctx.restore();
    };

    const cx = w * 0.5;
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

    // Celtic wheel-compass crest
    drawCarved(() => {
      ctx.beginPath();
      ctx.arc(cx, 126, 46, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, 66);
      ctx.lineTo(cx + 16, 110);
      ctx.lineTo(cx + 60, 126);
      ctx.lineTo(cx + 16, 142);
      ctx.lineTo(cx, 186);
      ctx.lineTo(cx - 16, 142);
      ctx.lineTo(cx - 60, 126);
      ctx.lineTo(cx - 16, 110);
      ctx.closePath();
      ctx.stroke();
    }, true);

    // Archaic Ogham / Breton rune bars
    const rows = [232, 282, 332, 382];
    drawCarved(() => {
      for (let i = 0; i < rows.length; i++) {
        const y = rows[i];
        ctx.beginPath();
        ctx.moveTo(60, y);
        ctx.lineTo(w - 60, y);
        ctx.stroke();
        const notches = 4 + (i % 2);
        for (let n = 0; n < notches; n++) {
          const nx = 78 + n * ((w - 156) / Math.max(1, notches - 1));
          ctx.beginPath();
          ctx.moveTo(nx, y - 14);
          ctx.lineTo(nx + ((n + i) % 2 === 0 ? 7 : -7), y + 14);
          ctx.stroke();
        }
      }
    }, true);

    // Wave sigil base
    drawCarved(() => {
      ctx.beginPath();
      ctx.moveTo(52, 434);
      ctx.quadraticCurveTo(92, 412, 128, 434);
      ctx.quadraticCurveTo(164, 456, 204, 434);
      ctx.stroke();
    }, false);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function buildSlateRoofTexture(): THREE.CanvasTexture | THREE.DataTexture {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([46, 54, 58, 255]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rng = seededRng(8831);
    ctx.fillStyle = '#262f34';
    ctx.fillRect(0, 0, size, size);
    const rows = 10;
    const cols = 8;
    const rh = size / rows;
    const cw = size / cols;
    const tones = ['#2c353b', '#364047', '#242d32', '#3c464a', '#2e383d'];
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + off;
        const y = r * rh;
        ctx.fillStyle = tones[Math.floor(rng() * tones.length)];
        ctx.fillRect(x + 1, y + 1, cw - 2, rh - 2);
        ctx.strokeStyle = 'rgba(11, 15, 18, 0.85)';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(x + 0.5, y + 0.5, cw - 1, rh - 1);
        if (rng() > 0.68) {
          ctx.fillStyle = 'rgba(72, 92, 54, 0.28)';
          ctx.beginPath();
          ctx.ellipse(x + cw * 0.4, y + rh * 0.82, 7, 3.2, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// SUB-LANDMARKS
// ============================================================================

const PenHirLandmark: React.FC<{
  cleared: boolean;
  graniteMat: THREE.MeshToonMaterial;
  ironMat: THREE.MeshToonMaterial;
  outlineMat: THREE.MeshBasicMaterial;
  glowTex: THREE.Texture;
}> = ({ cleared, graniteMat, ironMat, outlineMat, glowTex }) => {
  const veilMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const ringMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const wispMatRef = useRef<THREE.MeshBasicMaterial | null>(null);

  const { crossY, crossGeo, crossOutlineGeo, plinthGeo, parapetGeo, encY, encRingGeo, monolithGeo } = useMemo(() => {
    const cy = getTerrainHeight(PEN_HIR_CROSS_POS.x, PEN_HIR_CROSS_POS.z);
    const ey = getTerrainHeight(WORLD_LANDMARKS.penHirEncounter.x, WORLD_LANDMARKS.penHirEncounter.z);
    const eRingGeo = buildTerrainRingGeo(
      WORLD_LANDMARKS.penHirEncounter.x,
      ey,
      WORLD_LANDMARKS.penHirEncounter.z,
      0,
      0,
      2.1,
      2.55,
      32,
      0.08
    );

    // Stepped plinth extending deeply (-2.2m) so cliff slope never floats any corner
    const pParts: THREE.BufferGeometry[] = [];
    const base1 = new THREE.BoxGeometry(2.35, 2.5, 2.35);
    base1.translate(0, -1.05, 0);
    const base2 = new THREE.BoxGeometry(1.75, 0.56, 1.75);
    base2.translate(0, 0.42, 0);
    const base3 = new THREE.BoxGeometry(1.18, 0.48, 1.18);
    base3.translate(0, 0.92, 0);
    pParts.push(base1, base2, base3);
    const pGeo = mergeGeoms(pParts);
    pParts.forEach((p) => p.dispose());
    paintVertexGradient(pGeo, '#626968', '#8d948f');

    // Tall chamfered coastal granite memorial cross (readable from the sea & inland ridge)
    const cParts: THREE.BufferGeometry[] = [];
    const shaft = new THREE.CylinderGeometry(0.18, 0.28, 4.9, 6);
    shaft.translate(0, 3.55, 0);
    const arm = new THREE.BoxGeometry(2.35, 0.34, 0.32);
    arm.translate(0, 4.78, 0);
    const cap = new THREE.CylinderGeometry(0.12, 0.22, 0.36, 6);
    cap.translate(0, 6.12, 0);
    cParts.push(shaft, arm, cap);
    const cGeo = mergeGeoms(cParts);
    cParts.forEach((p) => p.dispose());
    paintVertexGradient(cGeo, '#737b79', '#9ea6a0');
    const cOutlineGeo = buildUniformOutlineGeo(cGeo, 0.028);

    const parGeo = buildDryStoneWallRunsGeo(
      PEN_HIR_PARAPET_RUNS,
      1.08,
      0.78,
      1.1,
      901,
      '#4f5658',
      '#7f8682',
      '#69736a'
    );

    const monoGeo = buildFacetedRockGeo(
      0.66,
      1.85,
      0.44,
      1,
      941,
      '#454d52',
      '#7d8683',
      '#5d6c53',
      8,
      -1.6
    );

    return {
      crossY: cy,
      crossGeo: cGeo,
      crossOutlineGeo: cOutlineGeo,
      plinthGeo: pGeo,
      parapetGeo: parGeo,
      encY: ey,
      encRingGeo: eRingGeo,
      monolithGeo: monoGeo,
    };
  }, []);

  const ringStones = useMemo(() => {
    const ex = WORLD_LANDMARKS.penHirEncounter.x;
    const ez = WORLD_LANDMARKS.penHirEncounter.z;
    return [0, 1.25, 2.55, 3.9, 5.15].map((ang, i) => {
      const sx = ex + Math.cos(ang) * 7.6;
      const sz = ez + Math.sin(ang) * 7.6;
      return {
        x: sx,
        y: getTerrainHeight(sx, sz) - 0.1,
        z: sz,
        ry: -ang + 0.4,
        scale: 0.78 + (i % 3) * 0.16,
      };
    });
  }, []);

  useEffect(() => {
    return () => {
      crossGeo.dispose();
      crossOutlineGeo.dispose();
      plinthGeo.dispose();
      parapetGeo.dispose();
      encRingGeo.dispose();
      monolithGeo.dispose();
    };
  }, [crossGeo, crossOutlineGeo, plinthGeo, parapetGeo, encRingGeo, monolithGeo]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.1);
    if (ringMatRef.current) {
      ringMatRef.current.opacity = cleared ? 0.12 : 0.34 + pulse * 0.22;
    }
    if (veilMatRef.current) {
      veilMatRef.current.opacity = cleared ? 0.0 : 0.22 + pulse * 0.16;
    }
    if (wispMatRef.current) {
      wispMatRef.current.opacity = cleared ? 0.0 : 0.28 + pulse * 0.14;
    }
  });

  return (
    <group name="landmark_pen_hir">
      {/* Pointe de Pen-Hir coastal Cross monument */}
      <group position={[PEN_HIR_CROSS_POS.x, crossY, PEN_HIR_CROSS_POS.z]} rotation={[0, -0.92, 0]}>
        <mesh geometry={plinthGeo} material={graniteMat} castShadow receiveShadow />
        <mesh geometry={crossGeo} material={graniteMat} castShadow receiveShadow />
        <mesh geometry={crossOutlineGeo} material={outlineMat} />
        {/* Forged dark-iron straps & cross bolts */}
        <mesh position={[0, 4.78, 0]} material={ironMat}>
          <boxGeometry args={[0.52, 0.42, 0.4]} />
        </mesh>
        <mesh position={[0, 2.2, 0]} material={ironMat}>
          <boxGeometry args={[0.56, 0.14, 0.56]} />
        </mesh>
      </group>

      {/* Low coastal dry-stone lookout parapet */}
      <mesh geometry={parapetGeo} material={graniteMat} castShadow receiveShadow />

      {/* Pen-Hir encounter ritual ring (center kept wide open for combat staging) */}
      <group position={[WORLD_LANDMARKS.penHirEncounter.x, encY, WORLD_LANDMARKS.penHirEncounter.z]}>
        <mesh geometry={encRingGeo}>
          <meshBasicMaterial
            ref={ringMatRef}
            color={cleared ? '#6d827e' : '#4ec9bd'}
            transparent
            opacity={cleared ? 0.12 : 0.42}
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
        {!cleared && (
          <group position={[0, 1.4, 0]}>
            <mesh>
              <planeGeometry args={[2.6, 3.2]} />
              <meshBasicMaterial
                ref={veilMatRef}
                map={glowTex}
                color="#47c4b8"
                transparent
                opacity={0.28}
                depthWrite={false}
                side={THREE.DoubleSide}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
            <mesh rotation={[0, Math.PI / 2, 0]}>
              <planeGeometry args={[2.6, 3.2]} />
              <meshBasicMaterial
                ref={wispMatRef}
                map={glowTex}
                color="#6ad8cc"
                transparent
                opacity={0.28}
                depthWrite={false}
                side={THREE.DoubleSide}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
          </group>
        )}
      </group>
      {ringStones.map((rs, idx) => (
        <group key={idx} position={[rs.x, rs.y, rs.z]} rotation={[0, rs.ry, 0]} scale={[rs.scale, rs.scale, rs.scale]}>
          <mesh geometry={monolithGeo} material={graniteMat} castShadow receiveShadow />
          <mesh geometry={monolithGeo} material={outlineMat} scale={[1.045, 1.015, 1.045]} />
        </group>
      ))}
    </group>
  );
};

interface LanternAnchor {
  x: number;
  y: number;
  z: number;
  phase: number;
}

const YeunElezLandmark: React.FC<{
  cleared: boolean;
  graniteMat: THREE.MeshToonMaterial;
  oakMat: THREE.MeshToonMaterial;
  darkTimberMat: THREE.MeshToonMaterial;
  ironMat: THREE.MeshToonMaterial;
  outlineMat: THREE.MeshBasicMaterial;
  glowTex: THREE.Texture;
}> = ({ cleared, graniteMat, oakMat, darkTimberMat, ironMat, outlineMat, glowTex }) => {
  const bogWaterMat = useMemo(() => createYeunBogWaterShaderMaterial(), []);
  const mistMats = useMemo(
    () => [
      createMistShaderMaterial(1.3, 0.28, '#556861'),
      createMistShaderMaterial(2.7, 0.24, '#4f625c'),
      createMistShaderMaterial(4.1, 0.26, '#5c6e66'),
      createMistShaderMaterial(5.8, 0.23, '#4c5f5a'),
      createMistShaderMaterial(7.4, 0.27, '#586b64'),
      createMistShaderMaterial(9.1, 0.22, '#51635e'),
      createMistShaderMaterial(11.3, 0.25, '#5a6d65'),
      createMistShaderMaterial(13.6, 0.24, '#4e605b'),
    ],
    []
  );

  const wispRefs = useRef<Array<THREE.Group | null>>([]);
  const lanternGlassRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const lanternHaloRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const altarRingRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const altarVeilARef = useRef<THREE.MeshBasicMaterial | null>(null);
  const altarVeilBRef = useRef<THREE.MeshBasicMaterial | null>(null);

  const {
    deckGeo,
    timberGeo,
    postIronGeo,
    lanternAnchors,
    ringStoneGeos,
    isletEncounterY,
    altarRingGeo,
  } = useMemo(() => {
    const deckParts: THREE.BufferGeometry[] = [];
    const timberParts: THREE.BufferGeometry[] = [];
    const ironParts: THREE.BufferGeometry[] = [];
    const anchors: LanternAnchor[] = [];
    const rng = seededRng(2201);

    const buildCauseway = (cw: CausewayDef, cwIdx: number) => {
      const width = cw.halfWidth * 2.0 + 0.14;
      const deckY = cw.deckY;
      for (let s = 0; s < cw.points.length - 1; s++) {
        const [ax, az] = cw.points[s];
        const [bx, bz] = cw.points[s + 1];
        const len = Math.hypot(bx - ax, bz - az);
        const yaw = Math.atan2(bz - az, bx - ax);
        const cos = Math.cos(-yaw);
        const sin = Math.sin(-yaw);

        // Twin heavy longitudinal stringers underneath deck
        for (const side of [-1, 1]) {
          const beam = new THREE.BoxGeometry(len + 0.5, 0.22, 0.26);
          beam.translate(0, deckY - 0.22, side * (cw.halfWidth - 0.26));
          beam.rotateY(-yaw);
          beam.translate((ax + bx) * 0.5, 0, (az + bz) * 0.5);
          timberParts.push(beam);
        }

        // Individual transverse oak planks with subtle rustic gaps & Y jitter
        const plankCount = Math.max(4, Math.floor(len / 0.62));
        const plankStep = len / plankCount;
        for (let p = 0; p < plankCount; p++) {
          const u = (p + 0.5) / plankCount;
          const px = THREE.MathUtils.lerp(ax, bx, u);
          const pz = THREE.MathUtils.lerp(az, bz, u);
          const pGeo = new THREE.BoxGeometry(plankStep * 0.88, 0.14, width + (rng() - 0.5) * 0.14);
          pGeo.rotateZ((rng() - 0.5) * 0.015);
          pGeo.rotateY(-yaw + (rng() - 0.5) * 0.03);
          pGeo.translate(px, deckY - 0.07 + (rng() - 0.5) * 0.018, pz);
          deckParts.push(pGeo);
        }

        // Timber pilings driven into peat bed + occasional iron-bound guide lantern posts
        const pileCount = Math.max(2, Math.round(len / 6.5));
        for (let p = 0; p <= pileCount; p++) {
          const u = p / pileCount;
          const px = THREE.MathUtils.lerp(ax, bx, u);
          const pz = THREE.MathUtils.lerp(az, bz, u);
          const isGuidePost = p === 0 || (p === pileCount && s === cw.points.length - 2) || p % 2 === 1;
          const guideSide = (p + s + cwIdx) % 2 === 0 ? 1 : -1;

          for (const side of [-1, 1]) {
            const ox = side * (cw.halfWidth - 0.12) * sin;
            const oz = side * (cw.halfWidth - 0.12) * cos;
            const hasLanternPost = isGuidePost && side === guideSide;
            const topY = hasLanternPost ? deckY + 1.95 : deckY + 0.16;
            const botY = 18.2;
            const h = topY - botY;
            const piling = new THREE.CylinderGeometry(0.11, 0.135, h, 6);
            piling.translate(px + ox, botY + h * 0.5, pz + oz);
            timberParts.push(piling);

            if (hasLanternPost) {
              // Forged iron strap band + overhanging lantern arm pointing inward over deck
              const armDir = -side;
              const band = new THREE.BoxGeometry(0.28, 0.08, 0.28);
              band.translate(px + ox, deckY + 1.72, pz + oz);
              ironParts.push(band);

              const armX = px + ox + armDir * 0.22 * sin;
              const armZ = pz + oz + armDir * 0.22 * cos;
              const arm = new THREE.BoxGeometry(0.08, 0.07, 0.52);
              arm.rotateY(-yaw);
              arm.translate(armX, deckY + 1.84, armZ);
              ironParts.push(arm);

              const lx = px + ox + armDir * 0.44 * sin;
              const lz = pz + oz + armDir * 0.44 * cos;
              const hanger = new THREE.BoxGeometry(0.03, 0.16, 0.03);
              hanger.translate(lx, deckY + 1.76, lz);
              ironParts.push(hanger);
              const cap = new THREE.ConeGeometry(0.15, 0.12, 6);
              cap.translate(lx, deckY + 1.66, lz);
              ironParts.push(cap);
              const base = new THREE.CylinderGeometry(0.1, 0.09, 0.06, 6);
              base.translate(lx, deckY + 1.38, lz);
              ironParts.push(base);

              anchors.push({ x: lx, y: deckY + 1.52, z: lz, phase: anchors.length * 1.37 + cwIdx });
            }
          }
        }
      }
    };

    CAUSEWAYS.forEach((cw, idx) => buildCauseway(cw, idx));

    const ringGeos = YEUN_ISLET_RING_STONES.map((st, idx) => {
      const sx = WORLD_LANDMARKS.yeunIslet.x + st.dx;
      const sz = WORLD_LANDMARKS.yeunIslet.z + st.dz;
      const sy = getTerrainHeight(sx, sz);
      const geo = buildFacetedRockGeo(
        st.rx * 1.15,
        (st.h + 0.75) * 0.56,
        st.rz * 1.15,
        1,
        st.seed + idx * 17,
        '#383f3e',
        '#69726c',
        '#4c5e44',
        8,
        -(st.h + 0.75) * 0.5
      );
      return {
        x: sx,
        y: sy + (st.h - 0.75) * 0.5,
        z: sz,
        ry: st.ry,
        geo,
      };
    });

    const dGeo = mergeGeoms(deckParts);
    deckParts.forEach((g) => g.dispose());
    const tGeo = mergeGeoms(timberParts);
    timberParts.forEach((g) => g.dispose());
    const iGeo = mergeGeoms(ironParts);
    ironParts.forEach((g) => g.dispose());

    const isletY = getTerrainHeight(WORLD_LANDMARKS.yeunEncounter.x, WORLD_LANDMARKS.yeunEncounter.z);
    const aRingGeo = buildTerrainRingGeo(
      WORLD_LANDMARKS.yeunEncounter.x,
      isletY,
      WORLD_LANDMARKS.yeunEncounter.z,
      0,
      0,
      2.1,
      2.75,
      32,
      0.08
    );

    return {
      deckGeo: dGeo,
      timberGeo: tGeo,
      postIronGeo: iGeo,
      lanternAnchors: anchors,
      ringStoneGeos: ringGeos,
      isletEncounterY: isletY,
      altarRingGeo: aRingGeo,
    };
  }, []);

  const mistPlacements = useMemo(
    () => [
      { x: 185, y: 22.85, z: 455, sx: 54, sz: 42, ry: 0.2 },
      { x: 245, y: 23.4, z: 425, sx: 62, sz: 46, ry: -0.5 },
      { x: 318, y: 23.1, z: 468, sx: 58, sz: 44, ry: 1.1 },
      { x: 205, y: 24.1, z: 548, sx: 64, sz: 48, ry: 0.7 },
      { x: 342, y: 22.9, z: 565, sx: 60, sz: 46, ry: -0.9 },
      { x: 272, y: 25.1, z: 622, sx: 68, sz: 52, ry: 0.35 },
      { x: 168, y: 23.2, z: 505, sx: 48, sz: 40, ry: -1.4 },
      { x: 392, y: 23.5, z: 515, sx: 52, sz: 42, ry: 0.85 },
    ],
    []
  );

  const wispDefs = useMemo(() => {
    const rng = seededRng(2917);
    return Array.from({ length: 14 }, (_, i) => ({
      bx: 148 + rng() * 255,
      bz: 408 + rng() * 235,
      by: YEUN_WATER_LEVEL + 1.05 + rng() * 1.45,
      rx: 3.5 + rng() * 6.0,
      rz: 3.0 + rng() * 5.5,
      spd: 0.3 + rng() * 0.38,
      phase: i * 1.7 + rng() * Math.PI,
      color: i % 3 === 0 ? '#9ab87c' : i % 2 === 0 ? '#55d0b8' : '#72decb',
      scale: 0.95 + rng() * 0.65,
    }));
  }, []);

  useEffect(() => {
    return () => {
      bogWaterMat.dispose();
      mistMats.forEach((m) => m.dispose());
      deckGeo.dispose();
      timberGeo.dispose();
      postIronGeo.dispose();
      altarRingGeo.dispose();
      ringStoneGeos.forEach((r) => r.geo.dispose());
    };
  }, [bogWaterMat, mistMats, deckGeo, timberGeo, postIronGeo, altarRingGeo, ringStoneGeos]);

  useFrame(({ clock, scene }) => {
    const t = clock.elapsedTime;

    if (bogWaterMat.uniforms.uTime) bogWaterMat.uniforms.uTime.value = t;
    const fog = scene.fog as THREE.Fog | null;
    if (fog && fog.isFog) {
      if (bogWaterMat.uniforms.uFogColor) bogWaterMat.uniforms.uFogColor.value.copy(fog.color);
      if (bogWaterMat.uniforms.uFogNear) bogWaterMat.uniforms.uFogNear.value = fog.near;
      if (bogWaterMat.uniforms.uFogFar) bogWaterMat.uniforms.uFogFar.value = fog.far;
    }

    for (let i = 0; i < mistMats.length; i++) {
      mistMats[i].uniforms.uTime.value = t;
    }

    for (let i = 0; i < wispDefs.length; i++) {
      const grp = wispRefs.current[i];
      if (!grp) continue;
      const w = wispDefs[i];
      grp.position.x = w.bx + Math.sin(t * w.spd + w.phase) * w.rx;
      grp.position.z = w.bz + Math.cos(t * w.spd * 0.8 + w.phase) * w.rz;
      grp.position.y = w.by + Math.sin(t * 1.15 + w.phase) * 0.35;
      grp.rotation.y = t * 0.25 + w.phase;
    }

    for (let i = 0; i < lanternAnchors.length; i++) {
      const flicker =
        0.84 + Math.sin(t * 5.8 + lanternAnchors[i].phase) * 0.12 + Math.sin(t * 11.3 + i) * 0.06;
      const gm = lanternGlassRefs.current[i];
      if (gm) gm.emissiveIntensity = 1.65 * flicker;
      const hm = lanternHaloRefs.current[i];
      if (hm) hm.opacity = 0.42 * flicker;
    }

    const pulse = 0.5 + 0.5 * Math.sin(t * 1.9 + 0.5);
    if (altarRingRef.current) altarRingRef.current.opacity = cleared ? 0.12 : 0.36 + pulse * 0.2;
    if (altarVeilARef.current) altarVeilARef.current.opacity = cleared ? 0 : 0.26 + pulse * 0.14;
    if (altarVeilBRef.current) altarVeilBRef.current.opacity = cleared ? 0 : 0.24 + pulse * 0.14;
  });

  return (
    <group name="landmark_yeun_elez">
      {/* Elevated dark peat bog water surface covering x:[115..445], z:[375..705] */}
      <mesh
        position={[280, YEUN_WATER_LEVEL, 540]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={bogWaterMat}
        receiveShadow
      >
        <planeGeometry args={[330, 330, 24, 24]} />
      </mesh>

      {/* Solid weathered oak causeways */}
      <mesh geometry={deckGeo} material={oakMat} receiveShadow castShadow />
      <mesh geometry={timberGeo} material={darkTimberMat} castShadow receiveShadow />
      <mesh geometry={postIronGeo} material={ironMat} castShadow />

      {/* Flickering amber marsh guide lanterns (emissive + soft radial glow quads, zero spheres) */}
      {lanternAnchors.map((la, i) => (
        <group key={i} position={[la.x, la.y, la.z]}>
          <mesh>
            <boxGeometry args={[0.14, 0.22, 0.14]} />
            <meshStandardMaterial
              ref={(el) => {
                lanternGlassRefs.current[i] = el;
              }}
              color="#f0be6a"
              emissive="#e59738"
              emissiveIntensity={1.65}
              roughness={0.35}
            />
          </mesh>
          <mesh>
            <planeGeometry args={[1.65, 1.65]} />
            <meshBasicMaterial
              ref={(el) => {
                lanternHaloRefs.current[i] = el;
              }}
              map={glowTex}
              color="#e69e46"
              transparent
              opacity={0.42}
              depthWrite={false}
              side={THREE.DoubleSide}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
          <mesh rotation={[0, Math.PI / 2, 0]}>
            <planeGeometry args={[1.65, 1.65]} />
            <meshBasicMaterial
              map={glowTex}
              color="#e69e46"
              transparent
              opacity={0.34}
              depthWrite={false}
              side={THREE.DoubleSide}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        </group>
      ))}

      {/* Youdig sunken peat islet stone ring */}
      {ringStoneGeos.map((rs, idx) => (
        <group key={idx} position={[rs.x, rs.y, rs.z]} rotation={[0, rs.ry, 0]}>
          <mesh geometry={rs.geo} material={graniteMat} castShadow receiveShadow />
          <mesh geometry={rs.geo} material={outlineMat} scale={[1.045, 1.015, 1.045]} />
        </group>
      ))}

      {/* Youdig encounter altar ring (kept flat at center for combat staging) */}
      <group
        position={[
          WORLD_LANDMARKS.yeunEncounter.x,
          isletEncounterY,
          WORLD_LANDMARKS.yeunEncounter.z,
        ]}
      >
        <mesh geometry={altarRingGeo}>
          <meshBasicMaterial
            ref={altarRingRef}
            color={cleared ? '#5f736e' : '#4cc8a8'}
            transparent
            opacity={cleared ? 0.12 : 0.42}
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
        {!cleared && (
          <group position={[0, 1.35, 0]}>
            <mesh>
              <planeGeometry args={[2.8, 3.0]} />
              <meshBasicMaterial
                ref={altarVeilARef}
                map={glowTex}
                color="#49c9a8"
                transparent
                opacity={0.28}
                depthWrite={false}
                side={THREE.DoubleSide}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
            <mesh rotation={[0, Math.PI / 2, 0]}>
              <planeGeometry args={[2.8, 3.0]} />
              <meshBasicMaterial
                ref={altarVeilBRef}
                map={glowTex}
                color="#67dec0"
                transparent
                opacity={0.26}
                depthWrite={false}
                side={THREE.DoubleSide}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
          </group>
        )}
      </group>

      {/* Feux Follets (will-o'-the-wisps: crossed soft additive quads, NO spheres!) */}
      {wispDefs.map((w, i) => (
        <group
          key={i}
          ref={(el) => {
            wispRefs.current[i] = el;
          }}
          position={[w.bx, w.by, w.bz]}
          scale={[w.scale, w.scale * 1.25, w.scale]}
        >
          <mesh>
            <planeGeometry args={[1.4, 1.4]} />
            <meshBasicMaterial
              map={glowTex}
              color={w.color}
              transparent
              opacity={0.52}
              depthWrite={false}
              side={THREE.DoubleSide}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
          <mesh rotation={[0, Math.PI / 2, 0]}>
            <planeGeometry args={[1.4, 1.4]} />
            <meshBasicMaterial
              map={glowTex}
              color={w.color}
              transparent
              opacity={0.52}
              depthWrite={false}
              side={THREE.DoubleSide}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        </group>
      ))}

      {/* 8 Swirling low bog mist planes */}
      {mistPlacements.map((mp, i) => (
        <mesh
          key={i}
          position={[mp.x, mp.y, mp.z]}
          rotation={[-Math.PI / 2 + 0.04, 0, mp.ry]}
          material={mistMats[i]}
        >
          <planeGeometry args={[mp.sx, mp.sz]} />
        </mesh>
      ))}
    </group>
  );
};

const BraspartsChapelLandmark: React.FC<{
  sealsReady: boolean;
  bellRung: boolean;
  ironMat: THREE.MeshToonMaterial;
  oakMat: THREE.MeshToonMaterial;
  outlineMat: THREE.MeshBasicMaterial;
  glowTex: THREE.Texture;
}> = ({ sealsReady, bellRung, ironMat, oakMat, outlineMat, glowTex }) => {
  const bellRef = useRef<THREE.Group | null>(null);
  const altarLightRef = useRef<THREE.PointLight | null>(null);
  const flameRefs = useRef<Array<THREE.Mesh | null>>([]);
  const pullAuraMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const pullRingMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const bellShockwaveRefs = useRef<Array<THREE.Mesh | null>>([]);
  const bellShockwaveMatsRef = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const bellSwAccumRef = useRef<number>(0);

  const {
    chapelY,
    masonryMat,
    darkStoneMat,
    slateMat,
    timberMat,
    bellMat,
    ropeMat,
    gableGeo,
    stepsGeo,
    enclosGeo,
    ropeGeo,
    shockwaveGeo,
  } = useMemo(() => {
    const bc = WORLD_LANDMARKS.braspartsChapel;
    const cy = getTerrainHeight(bc.x, bc.z);

    const mMat = createBdToonMaterial('#919791', {
      textureKind: 'masonry',
      textureRepeat: [2.2, 1.5],
      bumpScale: 0.075,
      rimColor: '#8d9ca0',
      rimStrength: 0.16,
    });
    const dMat = createBdToonMaterial('#5f6768', {
      textureKind: 'granite',
      textureRepeat: 2,
      bumpScale: 0.07,
      rimColor: '#7b8a8d',
      rimStrength: 0.14,
    });
    const sTex = buildSlateRoofTexture();
    const sMat = new THREE.MeshToonMaterial({
      color: new THREE.Color('#cad2d4'),
      map: sTex,
      bumpMap: sTex,
      bumpScale: 0.06,
      side: THREE.DoubleSide,
      fog: true,
    });
    const tMat = createBdToonMaterial('#3d3228', { textureKind: 'wood', textureRepeat: 1.5 });
    const bMat = createBdToonMaterial('#393730', { rimColor: '#9c8f76', rimStrength: 0.24 });
    const rMat = createBdToonMaterial('#9e875c', {
      textureKind: 'hatch',
      textureRepeat: [1, 4],
      rimColor: '#cdb98c',
      rimStrength: 0.14,
    });

    // Braided hemp Sanctuary Bell Pull Rope curving from handle up to the west clocher-mur arch
    const pullX = BRASPARTS_BELL_PULL_LOCAL.lx;
    const pullZ = BRASPARTS_BELL_PULL_LOCAL.lz;
    const ropeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(pullX, 1.05, pullZ),
      new THREE.Vector3(pullX, 2.32, pullZ + 0.04),
      new THREE.Vector3(pullX + 0.18, 4.1, pullZ + 0.36),
      new THREE.Vector3(-0.46, 7.55, 3.43),
    ]);
    const rGeo = new THREE.TubeGeometry(ropeCurve, 22, 0.032, 6, false);

    // Reusable acoustic shockwave ring geometry (3 emitted rings, zero allocs in useFrame)
    const swGeo = new THREE.TorusGeometry(1.0, 0.045, 8, 48);
    swGeo.rotateX(Math.PI * 0.5);

    // Iconic Breton clocher-mur (bell-gable) silhouette rising to y=+10.4m above chapel floor
    const gParts: THREE.BufferGeometry[] = [];
    const baseTri = new THREE.ExtrudeGeometry(
      (() => {
        const sh = new THREE.Shape();
        sh.moveTo(-2.84, 3.8);
        sh.lineTo(2.84, 3.8);
        sh.lineTo(1.25, 6.85);
        sh.lineTo(1.05, 8.95);
        sh.lineTo(-1.05, 8.95);
        sh.lineTo(-1.25, 6.85);
        sh.closePath();
        // Twin pierced bell arches
        const holeL = new THREE.Path();
        holeL.absellipse(-0.46, 7.62, 0.28, 0.56, 0, Math.PI * 2, false, 0);
        const holeR = new THREE.Path();
        holeR.absellipse(0.46, 7.62, 0.28, 0.56, 0, Math.PI * 2, false, 0);
        sh.holes.push(holeL, holeR);
        return sh;
      })(),
      { depth: 0.48, bevelEnabled: false }
    );
    baseTri.translate(0, 0, -0.24);
    gParts.push(baseTri);

    // Rear gable triangle matching roof pitch
    const rearTri = new THREE.ExtrudeGeometry(
      (() => {
        const sh = new THREE.Shape();
        sh.moveTo(-2.84, 3.8);
        sh.lineTo(2.84, 3.8);
        sh.lineTo(0, 6.85);
        sh.closePath();
        return sh;
      })(),
      { depth: 0.48, bevelEnabled: false }
    );
    rearTri.translate(0, 0, -6.86 - 0.24);
    gParts.push(rearTri);

    // Bell-gable finial crown & cross
    const cap = new THREE.ConeGeometry(1.18, 1.05, 4);
    cap.rotateY(Math.PI / 4);
    cap.translate(0, 9.48, 0);
    const crossV = new THREE.BoxGeometry(0.16, 1.15, 0.16);
    crossV.translate(0, 10.25, 0);
    const crossH = new THREE.BoxGeometry(0.76, 0.15, 0.15);
    crossH.translate(0, 10.42, 0);
    gParts.push(cap, crossV, crossH);

    // Flanking stone buttress pinnacles
    for (const sx of [-1.2, 1.2]) {
      const pin = new THREE.ConeGeometry(0.24, 0.9, 4);
      pin.rotateY(Math.PI / 4);
      pin.translate(sx, 7.25, 0);
      gParts.push(pin);
    }

    const gGeo = mergeGeoms(gParts);
    gParts.forEach((g) => g.dispose());

    // Stone entrance steps descending front terrace toward SW trail
    const stParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const step = new THREE.BoxGeometry(2.6 + i * 0.18, 0.36, 0.62);
      step.translate(0, -0.05 - i * 0.24, 3.92 + i * 0.56);
      stParts.push(step);
    }
    const stGeo = mergeGeoms(stParts);
    stParts.forEach((g) => g.dispose());

    // Low dry-stone enclos terrace curb hugging chapel flanks (no invisible collider mismatch!)
    const eParts: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
      const side = new THREE.BoxGeometry(0.42, 0.58, 8.6);
      side.translate(sx * 3.45, -0.1, 0.2);
      const post = new THREE.BoxGeometry(0.56, 1.05, 0.56);
      post.translate(sx * 2.55, 0.2, 4.9);
      eParts.push(side, post);
    }
    const backCurb = new THREE.BoxGeometry(7.32, 0.58, 0.42);
    backCurb.translate(0, -0.1, -4.1);
    eParts.push(backCurb);
    const eGeo = mergeGeoms(eParts);
    eParts.forEach((g) => g.dispose());

    return {
      chapelY: cy,
      masonryMat: mMat,
      darkStoneMat: dMat,
      slateMat: sMat,
      timberMat: tMat,
      bellMat: bMat,
      ropeMat: rMat,
      gableGeo: gGeo,
      stepsGeo: stGeo,
      enclosGeo: eGeo,
      ropeGeo: rGeo,
      shockwaveGeo: swGeo,
    };
  }, []);

  useEffect(() => {
    return () => {
      masonryMat.dispose();
      darkStoneMat.dispose();
      slateMat.map?.dispose();
      slateMat.dispose();
      timberMat.dispose();
      bellMat.dispose();
      ropeMat.dispose();
      gableGeo.dispose();
      stepsGeo.dispose();
      enclosGeo.dispose();
      ropeGeo.dispose();
      shockwaveGeo.dispose();
    };
  }, [masonryMat, darkStoneMat, slateMat, timberMat, bellMat, ropeMat, gableGeo, stepsGeo, enclosGeo, ropeGeo, shockwaveGeo]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const pulseTimer = runtimeState.braspartsBellPulseTimer;

    if (bellRef.current) {
      if (pulseTimer > 0.01) {
        const intensity = Math.min(1.0, pulseTimer / 1.4);
        bellRef.current.rotation.z =
          Math.sin(t * 4.4) * 0.68 * intensity + Math.sin(t * 1.45) * 0.085;
      } else {
        bellRef.current.rotation.z = Math.sin(t * 1.45) * 0.085;
      }
    }

    // Emit 3 expanding golden-cyan acoustic shockwave rings during bell toll
    if (pulseTimer > 0.01) {
      bellSwAccumRef.current = (bellSwAccumRef.current + dt * 0.72) % 1.0;
    }
    const swAlphaBase = Math.min(1.0, pulseTimer / 0.85);
    for (let i = 0; i < 3; i++) {
      const mesh = bellShockwaveRefs.current[i];
      const mat = bellShockwaveMatsRef.current[i];
      if (!mesh || !mat) continue;
      if (pulseTimer > 0.02) {
        const phase = (bellSwAccumRef.current + i / 3) % 1.0;
        mesh.visible = true;
        const sc = 0.8 + phase * 38.0;
        mesh.scale.set(sc, 1.0 + phase * 1.4, sc);
        mesh.position.y = 7.62 - phase * 1.25;
        mat.opacity = Math.max(0, (1.0 - phase) * 0.72 * swAlphaBase);
      } else {
        mesh.visible = false;
        mat.opacity = 0;
      }
    }

    // Soft additive golden-cyan aura on bell pull when all 3 seals are broken
    const auraPulse = 0.5 + 0.5 * Math.sin(t * 3.1);
    if (pullAuraMatRef.current) {
      pullAuraMatRef.current.opacity = sealsReady
        ? (bellRung ? 0.16 : 0.34) + auraPulse * (bellRung ? 0.12 : 0.24)
        : 0.0;
    }
    if (pullRingMatRef.current) {
      pullRingMatRef.current.opacity = sealsReady
        ? (bellRung ? 0.24 : 0.52) + auraPulse * 0.24
        : 0.0;
    }

    const flicker = 0.88 + Math.sin(t * 6.4) * 0.09 + Math.sin(t * 13.7) * 0.05;
    if (altarLightRef.current) {
      altarLightRef.current.intensity = 2.6 * flicker;
    }
    for (let i = 0; i < flameRefs.current.length; i++) {
      const fm = flameRefs.current[i];
      if (fm) {
        const s = 0.86 + Math.sin(t * 8.2 + i * 1.9) * 0.16;
        fm.scale.set(1, s, 1);
      }
    }
  });

  // Exact match to worldColliders.ts braspartsWalls
  const candles: ReadonlyArray<readonly [number, number, number]> = [
    [-0.56, 1.32, -2.02],
    [-0.36, 1.24, -2.28],
    [-0.18, 1.36, -2.06],
    [0.2, 1.34, -2.08],
    [0.38, 1.26, -2.26],
    [0.56, 1.3, -2.0],
  ];

  const roofSlopeLen = Math.hypot(3.38, 3.16);
  const roofPitch = Math.atan2(3.16, 3.38);

  return (
    <group
      name="landmark_brasparts_chapel"
      position={[WORLD_LANDMARKS.braspartsChapel.x, chapelY, WORLD_LANDMARKS.braspartsChapel.z]}
      rotation={[0, BRASPARTS_CHAPEL_FACING_YAW, 0]}
    >
      {/* Deep granite foundation plinth anchoring the peak slope */}
      <mesh position={[0, -1.55, 0]} material={darkStoneMat} receiveShadow castShadow>
        <boxGeometry args={[6.15, 3.3, 7.9]} />
      </mesh>
      <mesh position={[0, 0.05, 0]} material={darkStoneMat} receiveShadow>
        <boxGeometry args={[5.82, 0.18, 7.45]} />
      </mesh>

      {/* Hollow masonry walls (exact collider parity: 1.80m open doorway at lx ∈ [-0.90..+0.90], lz=+3.43) */}
      <mesh position={[-2.6, 1.95, 0]} material={masonryMat} castShadow receiveShadow>
        <boxGeometry args={[0.48, 3.85, 7.3]} />
      </mesh>
      <mesh position={[2.6, 1.95, 0]} material={masonryMat} castShadow receiveShadow>
        <boxGeometry args={[0.48, 3.85, 7.3]} />
      </mesh>
      <mesh position={[0, 1.95, -3.43]} material={masonryMat} castShadow receiveShadow>
        <boxGeometry args={[5.68, 3.85, 0.48]} />
      </mesh>
      <mesh position={[-1.87, 1.95, 3.43]} material={masonryMat} castShadow receiveShadow>
        <boxGeometry args={[1.94, 3.85, 0.48]} />
      </mesh>
      <mesh position={[1.87, 1.95, 3.43]} material={masonryMat} castShadow receiveShadow>
        <boxGeometry args={[1.94, 3.85, 0.48]} />
      </mesh>
      {/* Stone doorway lintel header leaving 2.45m walk-in headroom */}
      <mesh position={[0, 3.16, 3.43]} material={masonryMat} castShadow receiveShadow>
        <boxGeometry args={[1.92, 1.42, 0.5]} />
      </mesh>
      <mesh position={[0, 2.44, 3.48]} material={darkStoneMat} castShadow>
        <boxGeometry args={[2.12, 0.24, 0.56]} />
      </mesh>
      {/* Staggered corner stone quoins */}
      {[-2.8, 2.8].map((qx) =>
        [-3.62, 3.62].map((qz) =>
          [0.65, 1.45, 2.25, 3.05].map((qy) => (
            <mesh key={`${qx}_${qz}_${qy}`} position={[qx, qy, qz]} material={darkStoneMat} castShadow>
              <boxGeometry args={[0.26, 0.44, 0.26]} />
            </mesh>
          ))
        )
      )}

      {/* Narrow recessed glowing lancet slit windows on side walls */}
      {[-2.86, 2.86].map((wx) =>
        [-1.3, 1.1].map((wz) => (
          <mesh key={`${wx}_${wz}`} position={[wx, 2.25, wz]}>
            <boxGeometry args={[0.1, 1.15, 0.26]} />
            <meshStandardMaterial color="#e0b266" emissive="#d88f38" emissiveIntensity={1.1} roughness={0.4} />
          </mesh>
        ))
      )}

      {/* Clocher-mur bell gable + rear gable + ink outline hull */}
      <group position={[0, 0, 3.43]}>
        <mesh geometry={gableGeo} material={masonryMat} castShadow receiveShadow />
        <mesh geometry={gableGeo} material={outlineMat} scale={[1.025, 1.01, 1.025]} />
        {/* Hanging dark-bronze Breton bell inside west arch */}
        <group ref={bellRef} position={[-0.46, 7.82, 0]}>
          <mesh position={[0, -0.22, 0]} material={bellMat} castShadow>
            <cylinderGeometry args={[0.11, 0.22, 0.38, 10]} />
          </mesh>
          <mesh position={[0, 0.02, 0]} material={ironMat}>
            <boxGeometry args={[0.38, 0.08, 0.1]} />
          </mesh>
        </group>
        {/* Smaller secondary bell inside east arch */}
        <mesh position={[0.46, 7.64, 0]} material={bellMat} castShadow>
          <cylinderGeometry args={[0.08, 0.16, 0.28, 10]} />
        </mesh>
      </group>

      {/* Braided hemp Sanctuary Bell Pull Rope, wrought-iron guide ring & oak handle */}
      <mesh geometry={ropeGeo} material={ropeMat} castShadow />
      <group position={[BRASPARTS_BELL_PULL_LOCAL.lx, 0, BRASPARTS_BELL_PULL_LOCAL.lz]}>
        <mesh position={[0, 2.32, 0.04]} rotation={[Math.PI * 0.5, 0, 0]} material={ironMat}>
          <torusGeometry args={[0.085, 0.018, 6, 16]} />
        </mesh>
        <mesh position={[0, 0.94, 0]} material={oakMat} castShadow>
          <cylinderGeometry args={[0.055, 0.045, 0.28, 8]} />
        </mesh>
        <mesh position={[0, 1.09, 0]} material={ironMat}>
          <cylinderGeometry args={[0.048, 0.048, 0.04, 8]} />
        </mesh>
        {/* Soft additive golden-cyan glow ring & aura when all 3 seals are cleared */}
        <mesh position={[0, 0.14, 0]} rotation={[-Math.PI * 0.5, 0, 0]}>
          <ringGeometry args={[0.42, 0.56, 28]} />
          <meshBasicMaterial
            ref={pullRingMatRef}
            color={bellRung ? '#7ee4d8' : '#e8c468'}
            transparent
            opacity={0}
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
        <mesh position={[0, 1.08, 0]}>
          <planeGeometry args={[1.35, 2.1]} />
          <meshBasicMaterial
            ref={pullAuraMatRef}
            map={glowTex}
            color={bellRung ? '#6ce8dc' : '#f0c66c'}
            transparent
            opacity={0}
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>

      {/* 3 Expanding golden-cyan acoustic shockwave rings from the clocher-mur bronze bell */}
      {[0, 1, 2].map((idx) => (
        <mesh
          key={`bell_sw_${idx}`}
          ref={(el) => {
            bellShockwaveRefs.current[idx] = el;
          }}
          geometry={shockwaveGeo}
          position={[-0.46, 7.62, 3.43]}
          visible={false}
          renderOrder={4}
        >
          <meshBasicMaterial
            ref={(el) => {
              bellShockwaveMatsRef.current[idx] = el;
            }}
            color={idx % 2 === 0 ? '#f0c86e' : '#6cf5e8'}
            transparent
            opacity={0}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      ))}

      {/* Steep dark-slate pitched roof + ridge tiles + interior oak collar beams */}
      <mesh
        position={[-1.66, 5.26, -0.15]}
        rotation={[0, 0, roofPitch]}
        material={slateMat}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[roofSlopeLen, 0.16, 7.25]} />
      </mesh>
      <mesh
        position={[1.66, 5.26, -0.15]}
        rotation={[0, 0, -roofPitch]}
        material={slateMat}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[roofSlopeLen, 0.16, 7.25]} />
      </mesh>
      <mesh position={[0, 6.86, -0.15]} material={darkStoneMat} castShadow>
        <cylinderGeometry args={[0.14, 0.14, 7.32, 6]} />
      </mesh>
      {/* Interior collar beams */}
      {[-2.0, -0.2, 1.6].map((bz) => (
        <mesh key={bz} position={[0, 3.82, bz]} material={timberMat}>
          <boxGeometry args={[5.0, 0.18, 0.2]} />
        </mesh>
      ))}

      {/* Entrance stone steps & low enclos perimeter curb */}
      <mesh geometry={stepsGeo} material={darkStoneMat} castShadow receiveShadow />
      <mesh geometry={enclosGeo} material={darkStoneMat} castShadow receiveShadow />

      {/* Warm candlelight threshold spill */}
      <mesh position={[0, 0.16, 4.35]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.1, 2.8]} />
        <meshBasicMaterial
          map={glowTex}
          color="#dc9c4c"
          transparent
          opacity={0.28}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Interior sanctuary stone altar (matching collider r=0.78 at lx=0, lz=-2.15) */}
      <mesh position={[0, 0.56, -2.15]} material={darkStoneMat} castShadow receiveShadow>
        <boxGeometry args={[1.56, 1.12, 0.88]} />
      </mesh>
      <mesh position={[0, 1.15, -2.15]} material={masonryMat} castShadow receiveShadow>
        <boxGeometry args={[1.72, 0.12, 1.02]} />
      </mesh>

      {/* Vigil candles & single warm sanctuary PointLight */}
      <pointLight
        ref={altarLightRef}
        position={[0, 2.1, -1.75]}
        color="#e8a44c"
        intensity={2.6}
        distance={11}
        decay={2}
      />
      {candles.map(([cx, cy, cz], i) => (
        <group key={i} position={[cx, cy, cz]}>
          <mesh>
            <cylinderGeometry args={[0.032, 0.038, 0.24, 6]} />
            <meshStandardMaterial color="#d6ccb0" roughness={0.85} />
          </mesh>
          <mesh
            ref={(el) => {
              flameRefs.current[i] = el;
            }}
            position={[0, 0.17, 0]}
          >
            <coneGeometry args={[0.025, 0.09, 5]} />
            <meshBasicMaterial color="#ffca74" />
          </mesh>
        </group>
      ))}
    </group>
  );
};

const ArreeCragsLandmark: React.FC<{
  cleared: boolean;
  outlineMat: THREE.MeshBasicMaterial;
  glowTex: THREE.Texture;
}> = ({ cleared, outlineMat, glowTex }) => {
  const crystalMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const encRingRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const encVeilARef = useRef<THREE.MeshBasicMaterial | null>(null);
  const encVeilBRef = useRef<THREE.MeshBasicMaterial | null>(null);

  const { quartzMat, watchWallGeo, spires, cairnGeo, crystalGeo, cairnY, encY, encRingGeo } = useMemo(() => {
    const qMat = createBdToonMaterial('#f2f4ee', {
      vertexColors: true,
      textureKind: 'granite',
      textureRepeat: 2.0,
      bumpScale: 0.065,
      rimColor: '#dce4dc',
      rimStrength: 0.34,
    });

    const wGeo = buildDryStoneWallRunsGeo(
      ROCH_RUZ_WALL_RUNS,
      1.35,
      0.86,
      1.2,
      4401,
      '#8a938f',
      '#c2c8be',
      '#d2d6cc'
    );

    // Jagged pale Armorican quartzite stacked crag spires flanking Trévézel & Roc'h Ruz
    // Placed around the ridge flanks so summit trails & encounter arena remain wide open!
    const spireSpecs: ReadonlyArray<{ x: number; z: number; rx: number; h: number; rz: number; tx: number; tz: number; ry: number; seed: number }> = [
      // Roc'h Trévézel ridge teeth
      { x: 496, z: 318, rx: 4.8, h: 11.5, rz: 3.1, tx: 0.14, tz: -0.22, ry: 0.4, seed: 4101 },
      { x: 521, z: 314, rx: 5.4, h: 13.8, rz: 3.4, tx: -0.1, tz: 0.24, ry: -0.65, seed: 4111 },
      { x: 527, z: 339, rx: 4.6, h: 10.2, rz: 3.2, tx: 0.18, tz: 0.12, ry: 1.1, seed: 4121 },
      { x: 497, z: 344, rx: 4.2, h: 9.0, rz: 2.9, tx: -0.12, tz: -0.18, ry: 2.0, seed: 4131 },
      // Roc'h Ruz summit crown pinnacles
      { x: 556, z: 484, rx: 5.8, h: 15.2, rz: 3.6, tx: -0.16, tz: 0.22, ry: 0.3, seed: 4201 },
      { x: 562, z: 502, rx: 5.2, h: 13.6, rz: 3.5, tx: 0.14, tz: 0.2, ry: -0.8, seed: 4211 },
      { x: 542, z: 512, rx: 4.9, h: 11.4, rz: 3.3, tx: 0.2, tz: -0.1, ry: 1.4, seed: 4221 },
      { x: 530, z: 506, rx: 4.1, h: 8.8, rz: 2.8, tx: -0.08, tz: -0.2, ry: 2.4, seed: 4231 },
      { x: 555, z: 468, rx: 4.5, h: 10.6, rz: 3.0, tx: -0.18, tz: 0.14, ry: -1.3, seed: 4241 },
    ];
    const spList = spireSpecs.map((sp) => {
      const sy = getTerrainHeight(sp.x, sp.z);
      const geo = buildFacetedRockGeo(
        sp.rx,
        sp.h * 0.58,
        sp.rz,
        1,
        sp.seed,
        '#9da6a0',
        '#d8ddd4',
        '#b4baa6',
        9,
        -sp.h * 0.55
      );
      return {
        x: sp.x,
        y: sy + sp.h * 0.28,
        z: sp.z,
        tx: sp.tx,
        tz: sp.tz,
        ry: sp.ry,
        geo,
      };
    });

    // Quartz summit cairn base (matches collider r=1.35 at ROCH_RUZ_CAIRN_POS)
    const cgParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const g = buildFacetedRockGeo(
        0.58,
        0.48,
        0.52,
        1,
        4500 + i * 19,
        '#8a938f',
        '#c6ccc2',
        '#b0b7a4',
        7,
        -0.8
      );
      g.translate(Math.cos(ang) * 0.72, 0.2, Math.sin(ang) * 0.72);
      cgParts.push(g);
    }
    const coreRock = buildFacetedRockGeo(0.95, 1.05, 0.9, 1, 4599, '#919a95', '#cfd5cb', '#b3baa7', 8, -1.2);
    coreRock.translate(0, 0.48, 0);
    cgParts.push(coreRock);
    const cGeo = mergeGeoms(cgParts);
    cgParts.forEach((p) => p.dispose());

    // Angled hexagonal quartz crystal crown
    const crParts: THREE.BufferGeometry[] = [];
    const shards: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
      [0, 1.75, 0, 0.24, 1.65, 0.08],
      [-0.32, 1.38, 0.16, 0.16, 1.15, -0.34],
      [0.34, 1.42, -0.14, 0.18, 1.25, 0.36],
      [0.12, 1.28, 0.3, 0.14, 0.95, 0.26],
    ];
    for (const [sx, sy, sz, rad, h, tilt] of shards) {
      const cyl = new THREE.CylinderGeometry(0.02, rad, h, 6);
      cyl.rotateZ(tilt);
      cyl.rotateX(tilt * 0.6);
      cyl.translate(sx, sy, sz);
      crParts.push(cyl);
    }
    const crGeo = mergeGeoms(crParts);
    crParts.forEach((p) => p.dispose());

    const encBaseY = getTerrainHeight(
      WORLD_LANDMARKS.rochRuzEncounter.x,
      WORLD_LANDMARKS.rochRuzEncounter.z
    );
    const eRingGeo = buildTerrainRingGeo(
      WORLD_LANDMARKS.rochRuzEncounter.x,
      encBaseY,
      WORLD_LANDMARKS.rochRuzEncounter.z,
      0,
      0,
      2.0,
      2.55,
      32,
      0.08
    );

    return {
      quartzMat: qMat,
      watchWallGeo: wGeo,
      spires: spList,
      cairnGeo: cGeo,
      crystalGeo: crGeo,
      cairnY: getTerrainHeight(ROCH_RUZ_CAIRN_POS.x, ROCH_RUZ_CAIRN_POS.z),
      encY: encBaseY,
      encRingGeo: eRingGeo,
    };
  }, []);

  useEffect(() => {
    return () => {
      quartzMat.dispose();
      watchWallGeo.dispose();
      spires.forEach((s) => s.geo.dispose());
      cairnGeo.dispose();
      crystalGeo.dispose();
      encRingGeo.dispose();
    };
  }, [quartzMat, watchWallGeo, spires, cairnGeo, crystalGeo, encRingGeo]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
    if (crystalMatRef.current) {
      crystalMatRef.current.emissiveIntensity = cleared ? 0.08 : 0.72 + pulse * 0.45;
    }
    if (encRingRef.current) {
      encRingRef.current.opacity = cleared ? 0.12 : 0.32 + pulse * 0.18;
    }
    if (encVeilARef.current) {
      encVeilARef.current.opacity = cleared ? 0 : 0.22 + pulse * 0.12;
    }
    if (encVeilBRef.current) {
      encVeilBRef.current.opacity = cleared ? 0 : 0.2 + pulse * 0.12;
    }
  });

  return (
    <group name="landmark_arree_crags">
      {/* Jagged pale quartzite crag tors with dark ink hulls */}
      {spires.map((sp, i) => (
        <group key={i} position={[sp.x, sp.y, sp.z]} rotation={[sp.tx, sp.ry, sp.tz]}>
          <mesh geometry={sp.geo} material={quartzMat} castShadow receiveShadow />
          <mesh geometry={sp.geo} material={outlineMat} scale={[1.024, 1.012, 1.024]} />
        </group>
      ))}

      {/* Crumbled dry-stone summit watch-wall */}
      <mesh geometry={watchWallGeo} material={quartzMat} castShadow receiveShadow />

      {/* Quartz summit cairn shrine */}
      <group position={[ROCH_RUZ_CAIRN_POS.x, cairnY, ROCH_RUZ_CAIRN_POS.z]}>
        <mesh geometry={cairnGeo} material={quartzMat} castShadow receiveShadow />
        <mesh geometry={crystalGeo}>
          <meshStandardMaterial
            ref={crystalMatRef}
            color={cleared ? '#9fb0aa' : '#cce2dc'}
            emissive={cleared ? '#4a5a56' : '#7ec4b6'}
            emissiveIntensity={cleared ? 0.08 : 0.9}
            roughness={0.32}
          />
        </mesh>
        <mesh geometry={crystalGeo} material={outlineMat} scale={[1.05, 1.015, 1.05]} />
      </group>

      {/* Roc'h Ruz summit encounter ring */}
      <group position={[WORLD_LANDMARKS.rochRuzEncounter.x, encY, WORLD_LANDMARKS.rochRuzEncounter.z]}>
        <mesh geometry={encRingGeo}>
          <meshBasicMaterial
            ref={encRingRef}
            color={cleared ? '#73827d' : '#96cfc0'}
            transparent
            opacity={cleared ? 0.12 : 0.36}
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
        {!cleared && (
          <group position={[0, 1.35, 0]}>
            <mesh>
              <planeGeometry args={[2.6, 2.9]} />
              <meshBasicMaterial
                ref={encVeilARef}
                map={glowTex}
                color="#88cbb8"
                transparent
                opacity={0.24}
                depthWrite={false}
                side={THREE.DoubleSide}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
            <mesh rotation={[0, Math.PI / 2, 0]}>
              <planeGeometry args={[2.6, 2.9]} />
              <meshBasicMaterial
                ref={encVeilBRef}
                map={glowTex}
                color="#d8b97c"
                transparent
                opacity={0.22}
                depthWrite={false}
                side={THREE.DoubleSide}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
          </group>
        )}
      </group>
    </group>
  );
};

const DiscoverableCalvaires: React.FC<{
  discovered: ReadonlyArray<string>;
  graniteMat: THREE.MeshToonMaterial;
  ironMat: THREE.MeshToonMaterial;
  outlineMat: THREE.MeshBasicMaterial;
  glowTex: THREE.Texture;
}> = ({ discovered, graniteMat, ironMat, outlineMat, glowTex }) => {
  const glassRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const haloRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const haloBRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const groundRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);

  const { plinthGeo, crossGeo, placements } = useMemo(() => {
    const pParts: THREE.BufferGeometry[] = [];
    const step1 = new THREE.BoxGeometry(1.72, 1.8, 1.72);
    step1.translate(0, -0.78, 0);
    const step2 = new THREE.BoxGeometry(1.22, 0.42, 1.22);
    step2.translate(0, 0.3, 0);
    const step3 = new THREE.BoxGeometry(0.76, 0.34, 0.76);
    step3.translate(0, 0.66, 0);
    pParts.push(step1, step2, step3);
    const pGeo = mergeGeoms(pParts);
    pParts.forEach((p) => p.dispose());

    const cParts: THREE.BufferGeometry[] = [];
    const shaft = new THREE.CylinderGeometry(0.11, 0.17, 2.65, 6);
    shaft.translate(0, 2.08, 0);
    const arm = new THREE.BoxGeometry(1.32, 0.22, 0.2);
    arm.translate(0, 2.86, 0);
    const wheel = new THREE.TorusGeometry(0.32, 0.055, 6, 16);
    wheel.translate(0, 2.86, 0);
    cParts.push(shaft, arm, wheel);
    const cGeo = mergeGeoms(cParts);
    cParts.forEach((p) => p.dispose());

    const yaws: Record<DiscoverableCalvaireDef['id'], number> = {
      calvaire_pen_hir: -1.14,
      calvaire_yeun: -2.05,
      calvaire_brasparts: 0.78,
      calvaire_roch_ruz: 1.05,
    };

    const list = DISCOVERABLE_CALVAIRES.map((cal) => ({
      def: cal,
      y: getTerrainHeight(cal.x, cal.z),
      yaw: yaws[cal.id],
    }));

    return { plinthGeo: pGeo, crossGeo: cGeo, placements: list };
  }, []);

  useEffect(() => {
    return () => {
      plinthGeo.dispose();
      crossGeo.dispose();
    };
  }, [plinthGeo, crossGeo]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    for (let i = 0; i < placements.length; i++) {
      const lit = discovered.includes(placements[i].def.id);
      const flicker = 0.85 + Math.sin(t * 5.2 + i * 2.1) * 0.11 + Math.sin(t * 10.7 + i) * 0.05;
      const gm = glassRefs.current[i];
      if (gm) {
        gm.emissiveIntensity = lit ? 1.85 * flicker : 0.0;
        gm.color.setHex(lit ? 0xf2c26b : 0x3b4448);
      }
      const hm = haloRefs.current[i];
      if (hm) hm.opacity = lit ? 0.5 * flicker : 0.0;
      const hmb = haloBRefs.current[i];
      if (hmb) hmb.opacity = lit ? 0.42 * flicker : 0.0;
      const gr = groundRefs.current[i];
      if (gr) gr.opacity = lit ? 0.24 * flicker : 0.0;
    }
  });

  const bracketYaw = -Math.atan2(0.22, 0.42);
  const bracketLen = Math.hypot(0.42, 0.22) + 0.06;

  return (
    <group name="finistere_discoverable_calvaires">
      {placements.map((pl, i) => (
        <group key={pl.def.id} position={[pl.def.x, pl.y, pl.def.z]} rotation={[0, pl.yaw, 0]}>
          <mesh geometry={plinthGeo} material={graniteMat} castShadow receiveShadow />
          <mesh geometry={crossGeo} material={graniteMat} castShadow receiveShadow />
          <mesh geometry={crossGeo} material={outlineMat} scale={[1.055, 1.015, 1.055]} />

          {/* Hanging wrought-iron storm lantern on projecting bracket */}
          <group position={[0.42, 1.98, 0.22]}>
            <mesh position={[-0.21, 0.22, -0.11]} rotation={[0, bracketYaw, 0]} material={ironMat}>
              <boxGeometry args={[bracketLen, 0.06, 0.06]} />
            </mesh>
            <mesh position={[0, 0.17, 0]} material={ironMat}>
              <boxGeometry args={[0.03, 0.12, 0.03]} />
            </mesh>
            <mesh position={[0, 0.12, 0]} material={ironMat}>
              <coneGeometry args={[0.14, 0.11, 6]} />
            </mesh>
            <mesh position={[0, -0.02, 0]}>
              <boxGeometry args={[0.13, 0.2, 0.13]} />
              <meshStandardMaterial
                ref={(el) => {
                  glassRefs.current[i] = el;
                }}
                color="#3b4448"
                emissive="#e89c3a"
                emissiveIntensity={0}
                roughness={0.38}
              />
            </mesh>
            <mesh position={[0, -0.15, 0]} material={ironMat}>
              <cylinderGeometry args={[0.09, 0.08, 0.05, 6]} />
            </mesh>
            {/* Soft additive amber halo quads (shown when discovered) */}
            <mesh>
              <planeGeometry args={[1.9, 1.9]} />
              <meshBasicMaterial
                ref={(el) => {
                  haloRefs.current[i] = el;
                }}
                map={glowTex}
                color="#ec9f46"
                transparent
                opacity={0}
                depthWrite={false}
                side={THREE.DoubleSide}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
            <mesh rotation={[0, Math.PI / 2, 0]}>
              <planeGeometry args={[1.9, 1.9]} />
              <meshBasicMaterial
                ref={(el) => {
                  haloBRefs.current[i] = el;
                }}
                map={glowTex}
                color="#ec9f46"
                transparent
                opacity={0}
                depthWrite={false}
                side={THREE.DoubleSide}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
          </group>

          {/* Subtle amber ground bounce glow when lit */}
          <mesh position={[0.42, 0.14, 0.22]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[3.2, 3.2]} />
            <meshBasicMaterial
              ref={(el) => {
                groundRefs.current[i] = el;
              }}
              map={glowTex}
              color="#e39d48"
              transparent
              opacity={0}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
};

const NEW_STELE_IDS: ReadonlyArray<LoreSteleDef['id']> = [
  'stele_pen_hir',
  'stele_yeun_entry',
  'stele_youdig',
  'stele_brasparts',
  'stele_roch_ruz',
];

const FinistereLoreSteles: React.FC<{
  readSteles: ReadonlyArray<string>;
  graniteMat: THREE.MeshToonMaterial;
  outlineMat: THREE.MeshBasicMaterial;
}> = ({ readSteles, graniteMat, outlineMat }) => {
  const glyphMatRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const haloMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);

  const { slabGeo, baseGeo, glyphTex, items } = useMemo(() => {
    const sGeo = buildFacetedRockGeo(
      0.46,
      0.78,
      0.22,
      1,
      7101,
      '#464f52',
      '#7d8683',
      '#5b6d52',
      7,
      -0.72
    );
    // Flatten front inscribed face cleanly so glyph tablet seats flush
    const sPos = sGeo.attributes.position;
    for (let i = 0; i < sPos.count; i++) {
      const z = sPos.getZ(i);
      if (z > 0.14) sPos.setZ(i, 0.14);
    }
    sGeo.computeVertexNormals();

    const bParts: THREE.BufferGeometry[] = [];
    const baseMain = buildFacetedRockGeo(0.58, 0.52, 0.48, 1, 7121, '#3f474a', '#707875', '#526348', 7, -0.5);
    baseMain.translate(0, -0.26, 0);
    bParts.push(baseMain);
    const bSideL = buildFacetedRockGeo(0.28, 0.24, 0.26, 1, 7131, '#434b4d', '#737b78', '#55674c', 6, -0.2);
    bSideL.translate(-0.42, 0.04, 0.14);
    bParts.push(bSideL);
    const bSideR = buildFacetedRockGeo(0.26, 0.22, 0.24, 1, 7141, '#434b4d', '#737b78', '#55674c', 6, -0.2);
    bSideR.translate(0.4, 0.02, 0.12);
    bParts.push(bSideR);
    const bGeo = mergeGeoms(bParts);
    bParts.forEach((p) => p.dispose());

    const gTex = buildLoreGlyphTexture();

    const yaws: Partial<Record<LoreSteleDef['id'], number>> = {
      stele_pen_hir: 1.11,
      stele_yeun_entry: 2.24,
      stele_youdig: -0.98,
      stele_brasparts: -0.92,
      stele_roch_ruz: -1.8,
    };

    const filtered = LORE_STELES.filter((st) => NEW_STELE_IDS.includes(st.id)).map((st, idx) => {
      const y = getTerrainHeight(st.x, st.z);
      const yaw = yaws[st.id] ?? 0;
      const ringGeo = buildTerrainRingGeo(st.x, y, st.z, yaw, 0.18, 0.42, 0.62, 28, 0.08);
      return {
        def: st,
        y,
        yaw,
        ringGeo,
        phase: idx * 1.9 + 0.4,
      };
    });

    return { slabGeo: sGeo, baseGeo: bGeo, glyphTex: gTex, items: filtered };
  }, []);

  useEffect(() => {
    return () => {
      slabGeo.dispose();
      baseGeo.dispose();
      glyphTex.dispose();
      items.forEach((it) => it.ringGeo.dispose());
    };
  }, [slabGeo, baseGeo, glyphTex, items]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const isRead = readSteles.includes(it.def.id);
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.3 + it.phase);
      const gm = glyphMatRefs.current[i];
      if (gm) {
        gm.emissiveIntensity = isRead ? 0.14 : 0.95 + pulse * 0.48;
        gm.opacity = isRead ? 0.52 : 0.94;
      }
      const hm = haloMatRefs.current[i];
      if (hm) {
        hm.opacity = isRead ? 0.05 : 0.24 + pulse * 0.14;
      }
    }
  });

  return (
    <group name="finistere_lore_steles">
      {items.map((it, idx) => (
        <group key={it.def.id} position={[it.def.x, it.y, it.def.z]} rotation={[0, it.yaw, 0]}>
          <mesh geometry={baseGeo} material={graniteMat} castShadow receiveShadow />
          <group position={[0, 0.72, 0]}>
            <mesh geometry={slabGeo} material={graniteMat} castShadow receiveShadow />
            <mesh geometry={slabGeo} material={outlineMat} scale={[1.036, 1.018, 1.036]} />
            <mesh position={[0, 0.04, 0.152]}>
              <planeGeometry args={[0.48, 0.92]} />
              <meshStandardMaterial
                ref={(el) => {
                  glyphMatRefs.current[idx] = el;
                }}
                map={glyphTex}
                emissiveMap={glyphTex}
                color="#7be0d4"
                emissive="#4fc7ba"
                emissiveIntensity={1.15}
                transparent
                opacity={0.94}
                alphaTest={0.08}
                depthWrite={false}
                roughness={0.48}
              />
            </mesh>
          </group>
          <mesh geometry={it.ringGeo}>
            <meshBasicMaterial
              ref={(el) => {
                haloMatRefs.current[idx] = el;
              }}
              color="#78dfd3"
              transparent
              opacity={0.28}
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
// ROOT EXPORT
// ============================================================================

export const FinistereLandmarks: React.FC = () => {
  const discoveredFastTravel = useGameStore((s) => s.discoveredFastTravel);
  const readSteles = useGameStore((s) => s.readSteles);
  const penHirCleared = useGameStore((s) => s.penHirCleared);
  const yeunElezCleared = useGameStore((s) => s.yeunElezCleared);
  const rochRuzCleared = useGameStore((s) => s.rochRuzCleared);
  const braspartsBellRung = useGameStore((s) => s.braspartsBellRung);
  const sealsReady = penHirCleared && yeunElezCleared && rochRuzCleared;

  const shared = useMemo(() => {
    const graniteMat = createBdToonMaterial('#c8ccc6', {
      vertexColors: true,
      textureKind: 'granite',
      textureRepeat: 2.0,
      bumpScale: 0.075,
      rimColor: '#8fa3a0',
      rimStrength: 0.18,
    });
    const oakMat = createBdToonMaterial('#5c4a38', {
      textureKind: 'wood',
      textureRepeat: [1.5, 1.5],
      bumpScale: 0.055,
      rimColor: '#7a7568',
      rimStrength: 0.14,
    });
    const darkTimberMat = createBdToonMaterial('#352a20', {
      textureKind: 'wood',
      textureRepeat: 1.5,
      bumpScale: 0.06,
      rimColor: '#606d6c',
      rimStrength: 0.1,
    });
    const ironMat = createBdToonMaterial('#232a2e', {
      rimColor: '#7e9094',
      rimStrength: 0.18,
    });
    const outlineMat = createInkOutlineMaterial('#0f1417');
    const glowTex = buildSoftGlowTexture();

    return { graniteMat, oakMat, darkTimberMat, ironMat, outlineMat, glowTex };
  }, []);

  useEffect(() => {
    return () => {
      shared.graniteMat.dispose();
      shared.oakMat.dispose();
      shared.darkTimberMat.dispose();
      shared.ironMat.dispose();
      shared.glowTex.dispose();
      // Note: outlineMat is shared via cachedOutlineMaterials inside bdMaterials.ts — do not dispose here.
    };
  }, [shared]);

  return (
    <group name="finistere_landmarks">
      <PenHirLandmark
        cleared={penHirCleared}
        graniteMat={shared.graniteMat}
        ironMat={shared.ironMat}
        outlineMat={shared.outlineMat}
        glowTex={shared.glowTex}
      />
      <YeunElezLandmark
        cleared={yeunElezCleared}
        graniteMat={shared.graniteMat}
        oakMat={shared.oakMat}
        darkTimberMat={shared.darkTimberMat}
        ironMat={shared.ironMat}
        outlineMat={shared.outlineMat}
        glowTex={shared.glowTex}
      />
      <BraspartsChapelLandmark
        sealsReady={sealsReady}
        bellRung={braspartsBellRung}
        ironMat={shared.ironMat}
        oakMat={shared.oakMat}
        outlineMat={shared.outlineMat}
        glowTex={shared.glowTex}
      />
      <ArreeCragsLandmark
        cleared={rochRuzCleared}
        outlineMat={shared.outlineMat}
        glowTex={shared.glowTex}
      />
      <DiscoverableCalvaires
        discovered={discoveredFastTravel}
        graniteMat={shared.graniteMat}
        ironMat={shared.ironMat}
        outlineMat={shared.outlineMat}
        glowTex={shared.glowTex}
      />
      <FinistereLoreSteles
        readSteles={readSteles}
        graniteMat={shared.graniteMat}
        outlineMat={shared.outlineMat}
      />
    </group>
  );
};
