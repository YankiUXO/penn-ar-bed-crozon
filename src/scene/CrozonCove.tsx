import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  PIERS,
  SEA_STACKS,
  WATER_LEVEL,
  WORLD_LANDMARKS,
  getTerrainHeight,
  getWaveHeight,
  type PierBox,
  type SeaStackDef,
} from '../config/crozonWorld';
import { runtimeState, useGameStore } from '../state/gameStore';
import {
  createBdToonMaterial,
  createBretonSeaShaderMaterial,
  createBretonTerrainMaterial,
  createInkOutlineMaterial,
  createMistShaderMaterial,
  createPaintedSkyTexture,
} from '../engine/shaders/bdMaterials';

// Deterministic PRNG helper
function createRng(seed: number): () => number {
  let s = Math.floor(seed * 9301 + 49297) % 233280;
  if (s <= 0) s += 233280;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

/**
 * Shortest distance from 2D point (px, pz) to segment (ax, az)-(bx, bz).
 */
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
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

// Muddy cliffside dirt trail waypoints winding from boarding pier -> beach -> Spectral Dolmen -> Menhir bluff
const TRAIL_POINTS: Array<[number, number]> = [
  [-5.8, 16.8],
  [-9.5, 19.8],
  [-13.5, 21.8],
  [-15.2, 18.0],
  [-17.2, 14.2],
  [-20.4, 11.2],
  [-23.2, 7.8],
];

function getDistanceToCliffTrail(x: number, z: number): number {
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

/**
 * Pure-Three.js BufferGeometry merger (preserves position, normal, uv, vertex color).
 */
function mergeBufferGeometries(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = geometries.map((g) => (g.index ? g.toNonIndexed() : g.clone()));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (const g of nonIndexed) {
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

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

/**
 * Thin wind-bent dark-olive Finistère coastal grass tussock (14 slender storm-swept blades).
 */
function buildWindBentGrassGeometry(): THREE.BufferGeometry {
  const rng = createRng(912);
  const parts: THREE.BufferGeometry[] = [];
  const rootCol = new THREE.Color('#38432d');
  const midCol = new THREE.Color('#4d5a3d');
  const tipCol = new THREE.Color('#6f7455');
  const tmp = new THREE.Color();

  const blades = 14;
  for (let i = 0; i < blades; i++) {
    const angle = (i / blades) * Math.PI * 2 + (rng() - 0.5) * 0.45;
    const h = 0.38 + rng() * 0.44;
    const w = 0.042 + rng() * 0.024;
    const arch = 0.20 + rng() * 0.28;

    const plane = new THREE.PlaneGeometry(w, h, 1, 3);
    plane.translate(0, h * 0.5, 0);

    const pos = plane.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) {
      const py = pos.getY(v);
      const hNorm = Math.max(0, Math.min(1, py / h));
      const taper = 1 - hNorm * 0.94;
      pos.setX(v, pos.getX(v) * taper);
      pos.setZ(v, hNorm * hNorm * arch);
      pos.setY(v, py * (1 - hNorm * 0.18));

      if (hNorm < 0.5) {
        tmp.copy(rootCol).lerp(midCol, hNorm * 2.0);
      } else {
        tmp.copy(midCol).lerp(tipCol, (hNorm - 0.5) * 2.0);
      }
      cols[v * 3 + 0] = tmp.r;
      cols[v * 3 + 1] = tmp.g;
      cols[v * 3 + 2] = tmp.b;
    }
    plane.setAttribute('color', new THREE.BufferAttribute(cols, 3));

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.16, angle, 0.12));
    const spread = 0.05 + rng() * 0.22;
    m.compose(
      new THREE.Vector3(Math.cos(angle) * spread, 0, Math.sin(angle) * spread),
      q,
      new THREE.Vector3(1, 1, 1)
    );
    plane.applyMatrix4(m);
    parts.push(plane);
  }

  const merged = mergeBufferGeometries(parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/**
 * Low gnarled wind-hugging dark-green coastal gorse bramble (ZERO cartoon cones!).
 */
function buildGorseBrambleGeometry(): THREE.BufferGeometry {
  const rng = createRng(419);
  const parts: THREE.BufferGeometry[] = [];
  const woodCol = new THREE.Color('#39402e');
  const darkLeafCol = new THREE.Color('#475438');
  const mutedBudCol = new THREE.Color('#8f753a');
  const tmp = new THREE.Color();

  const sprigs = 16;
  for (let i = 0; i < sprigs; i++) {
    const angle = (i / sprigs) * Math.PI * 2 + (rng() - 0.5) * 0.55;
    const len = 0.42 + rng() * 0.36;
    const w = 0.095 + rng() * 0.06;
    const hasMutedBud = rng() > 0.62;

    const sprig = new THREE.PlaneGeometry(w, len, 1, 3);
    sprig.translate(0, len * 0.48, 0);

    const pos = sprig.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) {
      const hNorm = Math.max(0, Math.min(1, pos.getY(v) / len));
      const widthMod = 0.55 + Math.sin(hNorm * Math.PI) * 0.75 * (1 - hNorm * 0.45);
      pos.setX(v, pos.getX(v) * widthMod);
      pos.setZ(v, hNorm * 0.34 + hNorm * hNorm * 0.18);
      pos.setY(v, pos.getY(v) * 0.58);

      if (hNorm < 0.45) {
        tmp.copy(woodCol).lerp(darkLeafCol, hNorm / 0.45);
      } else if (hasMutedBud) {
        tmp.copy(darkLeafCol).lerp(mutedBudCol, (hNorm - 0.45) / 0.55);
      } else {
        tmp.copy(darkLeafCol);
      }
      cols[v * 3 + 0] = tmp.r;
      cols[v * 3 + 1] = tmp.g;
      cols[v * 3 + 2] = tmp.b;
    }
    sprig.setAttribute('color', new THREE.BufferAttribute(cols, 3));

    const m = new THREE.Matrix4();
    const pitch = 0.52 + rng() * 0.42;
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(pitch, angle, (rng() - 0.5) * 0.35)
    );
    const r = 0.06 + rng() * 0.20;
    m.compose(
      new THREE.Vector3(Math.cos(angle) * r, 0.02, Math.sin(angle) * r),
      q,
      new THREE.Vector3(1, 1, 1)
    );
    sprig.applyMatrix4(m);
    parts.push(sprig);
  }

  const merged = mergeBufferGeometries(parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/**
 * Sparse wind-beaten dusty dark-mauve Breton wild heather sprigs hugging the bleak moor.
 */
function buildWildHeatherGeometry(): THREE.BufferGeometry {
  const rng = createRng(739);
  const parts: THREE.BufferGeometry[] = [];
  const stemCol = new THREE.Color('#3d4634');
  const midCol = new THREE.Color('#525245');
  const mauveTip = new THREE.Color('#745869');
  const tmp = new THREE.Color();

  const sprigs = 14;
  for (let i = 0; i < sprigs; i++) {
    const angle = (i / sprigs) * Math.PI * 2 + (rng() - 0.5) * 0.5;
    const len = 0.32 + rng() * 0.28;
    const w = 0.075 + rng() * 0.04;

    const sprig = new THREE.PlaneGeometry(w, len, 1, 3);
    sprig.translate(0, len * 0.5, 0);

    const pos = sprig.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) {
      const hNorm = Math.max(0, Math.min(1, pos.getY(v) / len));
      pos.setX(v, pos.getX(v) * (1 - hNorm * 0.65));
      pos.setZ(v, hNorm * hNorm * 0.24);
      pos.setY(v, pos.getY(v) * 0.72);

      if (hNorm < 0.45) {
        tmp.copy(stemCol).lerp(midCol, hNorm / 0.45);
      } else {
        tmp.copy(midCol).lerp(mauveTip, (hNorm - 0.45) / 0.55);
      }
      cols[v * 3 + 0] = tmp.r;
      cols[v * 3 + 1] = tmp.g;
      cols[v * 3 + 2] = tmp.b;
    }
    sprig.setAttribute('color', new THREE.BufferAttribute(cols, 3));

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0.38 + rng() * 0.35, angle, (rng() - 0.5) * 0.25)
    );
    const r = 0.05 + rng() * 0.20;
    m.compose(
      new THREE.Vector3(Math.cos(angle) * r, 0.01, Math.sin(angle) * r),
      q,
      new THREE.Vector3(1, 1, 1)
    );
    sprig.applyMatrix4(m);
    parts.push(sprig);
  }

  const merged = mergeBufferGeometries(parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/**
 * Sharp jagged broken wet Breton granite ledge/boulder geometry with damp moss streaks.
 */
function buildStratifiedBoulderGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.68, 1);
  const pos = g.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const cDark = new THREE.Color('#424b4f');
  const cMid = new THREE.Color('#5a6468');
  const cLit = new THREE.Color('#727a78');
  const cMoss = new THREE.Color('#58654b');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let vx = pos.getX(i);
    let vy = pos.getY(i);
    let vz = pos.getZ(i);

    const ang = Math.atan2(vz, vx);
    const facet = 1 + Math.sin(ang * 3 + 0.8) * 0.22 + Math.cos(ang * 5 - 1.2) * 0.11;
    vx *= facet * 1.24;
    vz *= facet * 0.92;
    vy = vy < -0.34 ? -0.34 : vy * 0.74 + Math.round(vy * 3.2) * 0.055;
    pos.setXYZ(i, vx, vy, vz);

    if (vy > 0.22) {
      tmp.copy(cLit).lerp(cMoss, Math.min(1, (vy - 0.22) * 2.6));
    } else if (vy > -0.08) {
      tmp.copy(cMid).lerp(cLit, (vy + 0.08) / 0.30);
    } else {
      tmp.copy(cDark);
    }
    cols[i * 3 + 0] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const faceted = g.toNonIndexed();
  g.dispose();
  faceted.computeVertexNormals();
  return faceted;
}

/**
 * Multi-Tiered Jagged Angular Breton Granite Crag Geometry for Sea Stacks & Reef Pillars (V4):
 * Merges 5 offset, stepped, sharply-faceted basalt/granite rock buttresses & tilted ledges
 * with mossy flat shelves — eliminating smooth cone silhouettes completely!
 */
function buildCraggySeaStackGeometry(stack: SeaStackDef): THREE.BufferGeometry {
  const rng = createRng(stack.seed * 137 + 19);
  const parts: THREE.BufferGeometry[] = [];
  const cWet = new THREE.Color('#2c363a');
  const cGranite = new THREE.Color('#4c565b');
  const cLightRock = new THREE.Color('#687170');
  const cMoss = new THREE.Color('#536146');
  const tmp = new THREE.Color();

  const buildCragColumn = (
    ox: number,
    oz: number,
    rTop: number,
    rBot: number,
    h: number,
    tiltX: number,
    tiltZ: number,
    subSeed: number
  ) => {
    const totalH = h + 4.4;
    const g = new THREE.CylinderGeometry(rTop, rBot, totalH, 7, 6, false);
    g.translate(0, totalH * 0.5 - 4.4, 0);

    const pos = g.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      let vx = pos.getX(i);
      let vy = pos.getY(i);
      let vz = pos.getZ(i);
      const ang = Math.atan2(vz, vx);
      const hNorm = Math.max(0, Math.min(1, (vy + 4.4) / totalH));

      // Sharp jagged terraced cliff shelves & angular fractures
      const shelf = Math.floor(hNorm * 4.0) * 0.08 - hNorm * 0.12;
      const ridge =
        Math.sin(ang * 3 + subSeed * 3.1 + hNorm * 2.2) * 0.24 +
        Math.cos(ang * 5 - subSeed * 1.9) * 0.14;
      const sc = 1 + ridge + shelf;

      vx = vx * sc + hNorm * tiltX * h * 0.22;
      vz = vz * sc + hNorm * tiltZ * h * 0.22;
      // Flat broken stepped crown with slight tilt
      if (hNorm > 0.88) {
        vy += (vx * 0.14 - vz * 0.11) + Math.sin(ang * 2 + subSeed) * 0.35;
      }
      pos.setXYZ(i, vx + ox, vy, vz + oz);

      if (vy < 1.1) {
        tmp.copy(cWet);
      } else if (hNorm > 0.84) {
        tmp.copy(cLightRock).lerp(cMoss, Math.min(1, (hNorm - 0.84) / 0.14));
      } else {
        tmp.copy(cGranite).lerp(cLightRock, Math.max(0, ridge * 2.0 + 0.18));
      }
      cols[i * 3 + 0] = tmp.r;
      cols[i * 3 + 1] = tmp.g;
      cols[i * 3 + 2] = tmp.b;
    }

    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return g;
  };

  // Primary jagged crag peak
  parts.push(
    buildCragColumn(
      0,
      0,
      stack.radius * 0.34,
      stack.radius * 0.88,
      stack.height,
      (rng() - 0.5) * 0.8,
      (rng() - 0.5) * 0.8,
      stack.seed
    )
  );

  // 4 stepped flanking basalt/granite rock shoulders & sea-level reef ledges
  const shoulderCount = 4;
  for (let s = 0; s < shoulderCount; s++) {
    const a = (s / shoulderCount) * Math.PI * 2 + rng() * 0.65;
    const dist = stack.radius * (0.42 + rng() * 0.28);
    const shHeight = stack.height * (0.32 + rng() * 0.42);
    const shRad = stack.radius * (0.38 + rng() * 0.26);
    parts.push(
      buildCragColumn(
        Math.cos(a) * dist,
        Math.sin(a) * dist,
        shRad * 0.55,
        shRad * 1.08,
        shHeight,
        Math.cos(a) * 0.4,
        Math.sin(a) * 0.4,
        stack.seed + s * 2.7
      )
    );
  }

  const merged = mergeBufferGeometries(parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/**
 * Weathered chiseled stone runes CanvasTexture for the Menhir & Spectral Dolmen.
 */
function createMenhirRuneTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;

  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, w, h);

  const drawChiseledGlowStroke = (drawFn: () => void) => {
    ctx.save();
    ctx.translate(-3, -3);
    ctx.strokeStyle = 'rgba(8, 13, 16, 0.88)';
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawFn();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(79, 194, 184, 0.34)';
    ctx.lineWidth = 13;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawFn();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = '#7de0d6';
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawFn();
    ctx.restore();
  };

  const cx = w * 0.5;
  const cy = h * 0.31;
  drawChiseledGlowStroke(() => {
    ctx.beginPath();
    ctx.arc(cx, cy, 74, 0, Math.PI * 2);
    ctx.stroke();

    for (let arm = 0; arm < 3; arm++) {
      const baseAngle = (arm * Math.PI * 2) / 3 - Math.PI / 2;
      ctx.beginPath();
      const steps = 34;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const r = 8 + t * 54;
        const a = baseAngle + t * 2.15;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      const tipAngle = baseAngle + 2.15;
      const scx = cx + Math.cos(tipAngle) * 44;
      const scy = cy + Math.sin(tipAngle) * 44;
      for (let j = 0; j <= 16; j++) {
        const u = j / 16;
        const sr = 18 * (1 - u * 0.72);
        const sa = tipAngle + u * Math.PI * 2.4;
        ctx.lineTo(scx + Math.cos(sa) * sr, scy + Math.sin(sa) * sr);
      }
      ctx.stroke();
    }
  });

  drawChiseledGlowStroke(() => {
    ctx.beginPath();
    ctx.moveTo(64, 285);
    ctx.lineTo(64, 345);
    ctx.moveTo(46, 305);
    ctx.lineTo(64, 285);
    ctx.lineTo(82, 305);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(128, 278);
    ctx.lineTo(128, 352);
    ctx.moveTo(128, 286);
    ctx.lineTo(152, 302);
    ctx.moveTo(128, 308);
    ctx.lineTo(150, 322);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(192, 285);
    ctx.lineTo(192, 345);
    ctx.moveTo(174, 298);
    ctx.lineTo(192, 316);
    ctx.lineTo(210, 298);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(76, 372);
    ctx.lineTo(76, 426);
    ctx.moveTo(76, 374);
    ctx.lineTo(100, 390);
    ctx.lineTo(76, 404);
    ctx.lineTo(102, 426);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(156, 374);
    ctx.lineTo(186, 422);
    ctx.moveTo(186, 374);
    ctx.lineTo(156, 422);
    ctx.moveTo(171, 368);
    ctx.lineTo(171, 428);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(128, 438);
    ctx.lineTo(148, 462);
    ctx.lineTo(128, 486);
    ctx.lineTo(108, 462);
    ctx.closePath();
    ctx.moveTo(116, 474);
    ctx.lineTo(104, 494);
    ctx.moveTo(140, 474);
    ctx.lineTo(152, 494);
    ctx.stroke();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Irregular storm-whipped whitewater surf collar ring for sea stacks.
 */
function buildFoamRingGeometry(radius: number, seed: number): THREE.BufferGeometry {
  const geom = new THREE.RingGeometry(radius * 0.94, radius * 1.66, 26, 1);
  geom.rotateX(-Math.PI / 2);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const wobble = 1 + Math.sin(a * 4 + seed * 3.1) * 0.16 + Math.cos(a * 7 - seed * 2.0) * 0.10;
    pos.setX(i, x * wobble);
    pos.setZ(i, z * wobble);
  }
  return geom;
}

/**
 * Heavy drifting dark layered Finistère storm cloud decks overhead.
 */
const StormCloudDeck: React.FC<{ lightningRef: React.MutableRefObject<number> }> = ({
  lightningRef,
}) => {
  const groupRefs = useRef<Array<THREE.Group | null>>([]);

  const { cloudDefs, darkCloudMat, rimCloudMat } = useMemo(() => {
    const rng = createRng(5120);
    const defs: Array<{
      x: number;
      y: number;
      z: number;
      scale: number;
      speed: number;
      hasRim: boolean;
      lobes: Array<[number, number, number, number]>;
    }> = [];

    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2 + (rng() - 0.5) * 0.35;
      const dist = 42 + rng() * 56;
      const cx = Math.cos(angle) * dist;
      const cz = Math.sin(angle) * dist;
      const cy = 24 + rng() * 14;
      const hasRim = cz < -12 && cx > -12;
      const lobes: Array<[number, number, number, number]> = [
        [0, 0, 0, 4.4 + rng() * 1.6],
        [-3.9, -0.5, 0.6, 3.1 + rng() * 1.1],
        [4.1, -0.4, -0.5, 3.3 + rng() * 1.2],
        [1.2, 1.4, 0.3, 2.8 + rng() * 0.9],
        [-2.0, 0.9, -0.8, 2.6 + rng() * 0.9],
      ];
      defs.push({
        x: cx,
        y: cy,
        z: cz,
        scale: 1.15 + rng() * 0.85,
        speed: 0.65 + rng() * 0.55,
        hasRim,
        lobes,
      });
    }

    const dMat = new THREE.MeshToonMaterial({
      color: '#343e44',
      emissive: '#1e2529',
      emissiveIntensity: 0.3,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      fog: true,
    });
    const rMat = new THREE.MeshToonMaterial({
      color: '#4e595d',
      emissive: '#3e484a',
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      fog: true,
    });

    return { cloudDefs: defs, darkCloudMat: dMat, rimCloudMat: rMat };
  }, []);

  useEffect(() => {
    return () => {
      darkCloudMat.dispose();
      rimCloudMat.dispose();
    };
  }, [darkCloudMat, rimCloudMat]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const flash = lightningRef.current;
    rimCloudMat.emissiveIntensity = 0.35 + flash * 1.85;
    darkCloudMat.emissiveIntensity = 0.30 + flash * 0.65;

    for (let i = 0; i < cloudDefs.length; i++) {
      const g = groupRefs.current[i];
      if (!g) continue;
      const c = cloudDefs[i];
      g.position.x = c.x + Math.sin(t * 0.065 * c.speed + i) * 9.5;
      g.position.y = c.y + Math.cos(t * 0.09 * c.speed + i * 1.4) * 0.6;
    }
  });

  return (
    <group>
      {cloudDefs.map((c, idx) => (
        <group
          key={idx}
          ref={(el) => {
            groupRefs.current[idx] = el;
          }}
          position={[c.x, c.y, c.z]}
          scale={[c.scale * 1.5, c.scale * 0.44, c.scale * 1.1]}
        >
          {c.lobes.map(([lx, ly, lz, r], li) => (
            <mesh key={li} position={[lx, ly, lz]} material={c.hasRim ? rimCloudMat : darkCloudMat}>
              <icosahedronGeometry args={[r, 1]} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
};

/**
 * Atmospheric Cloudbreak Light Shafts (Subtle Slanted Volumetric God-Rays) piercing the brooding storm clouds.
 */
const CloudbreakLightShafts: React.FC = () => {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const shaftMat = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#c8ccb8') },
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
        uniform vec3 uColor;
        varying vec2 vUv;

        void main() {
          float horiz = sin(vUv.x * 3.14159265);
          horiz = pow(max(horiz, 0.0), 2.4);
          float vert = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.22, vUv.y);
          float shimmer = 0.78 + 0.22 * sin(vUv.x * 11.0 + uTime * 0.45 + vUv.y * 3.0);
          float alpha = horiz * vert * shimmer * 0.085;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(uColor, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
  }, []);

  useEffect(() => {
    return () => {
      shaftMat.dispose();
    };
  }, [shaftMat]);

  useFrame(({ clock }) => {
    if (matRef.current) {
      matRef.current.uniforms.uTime.value = clock.elapsedTime;
    }
  });

  const shafts: Array<{
    pos: [number, number, number];
    rot: [number, number, number];
    size: [number, number];
  }> = [
    { pos: [19, 17, -19], rot: [0.08, -0.45, -0.34], size: [12, 34] },
    { pos: [4, 19, -28], rot: [0.05, -0.22, -0.30], size: [15, 38] },
    { pos: [34, 18, -28], rot: [0.06, -0.62, -0.32], size: [14, 36] },
    { pos: [-16, 18, -14], rot: [0.04, 0.28, -0.35], size: [11, 32] },
  ];

  return (
    <group>
      {shafts.map((s, idx) => (
        <mesh key={idx} position={s.pos} rotation={s.rot} renderOrder={6}>
          <planeGeometry args={s.size} />
          <primitive object={shaftMat} ref={idx === 0 ? matRef : undefined} attach="material" />
        </mesh>
      ))}
    </group>
  );
};

/**
 * Wind-Bent Gnarled Breton Coastal Pines & Twisted Oaks (9 sculpted dark-bark trees framing the cove,
 * Dolmen, Menhir ridge & cliff horizons just like dolmen-combat.jpeg — zero allocations in useFrame!).
 */
const BretonCoastalTrees: React.FC = () => {
  const canopyRefs = useRef<Array<THREE.Group | null>>([]);

  const { trees, barkMat, canopyDarkMat, canopyMidMat } = useMemo(() => {
    const bMat = createBdToonMaterial('#352d25', {
      textureKind: 'wood',
      textureRepeat: [1, 3],
      rimColor: '#697472',
      rimStrength: 0.14,
    });
    const cDark = createBdToonMaterial('#2a3625', {
      textureKind: 'hatch',
      textureRepeat: 2,
    });
    const cMid = createBdToonMaterial('#394630', {
      textureKind: 'hatch',
      textureRepeat: 2,
      rimColor: '#67775f',
      rimStrength: 0.14,
    });

    // Carefully positioned outside all trails, spawn, Menhir clearing & battle sightlines!
    const specs: Array<{ x: number; z: number; scale: number; leanYaw: number; seed: number }> = [
      { x: -19.8, z: 17.6, scale: 1.18, leanYaw: 0.45, seed: 11 }, // Frames Dolmen west flank
      { x: -11.4, z: 12.2, scale: 0.96, leanYaw: 0.62, seed: 23 }, // Frames Dolmen east bluff
      { x: -29.2, z: 11.4, scale: 1.24, leanYaw: 0.35, seed: 37 }, // Behind Menhir ridge
      { x: -27.8, z: 1.4, scale: 1.05, leanYaw: 0.52, seed: 41 }, // Northern Menhir cliff edge
      { x: -22.2, z: 25.4, scale: 1.32, leanYaw: 0.40, seed: 53 }, // Southern headland silhouette
      { x: -4.2, z: 26.8, scale: 1.12, leanYaw: 0.58, seed: 67 }, // Above pebble beach cliff
      { x: 27.6, z: -15.8, scale: 1.08, leanYaw: 0.48, seed: 79 }, // Chapel islet windward pine
      { x: 20.6, z: -25.2, scale: 0.95, leanYaw: 0.38, seed: 83 }, // Behind ruined chapel
      { x: -33.2, z: 18.8, scale: 1.36, leanYaw: 0.44, seed: 97 }, // High western cliff silhouette
    ];

    const built = specs.map((sp) => {
      const rng = createRng(sp.seed * 31);
      const y = getTerrainHeight(sp.x, sp.z);
      const h = (3.8 + rng() * 1.6) * sp.scale;
      const lean = 1.15 * sp.scale;

      // Sculpted gnarled wind-bent main trunk via CatmullRomCurve3 -> TubeGeometry
      const trunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.35, 0),
        new THREE.Vector3(lean * 0.22, h * 0.32, (rng() - 0.5) * 0.35),
        new THREE.Vector3(lean * 0.65, h * 0.68, (rng() - 0.5) * 0.42),
        new THREE.Vector3(lean * 1.15, h, (rng() - 0.5) * 0.35),
      ]);
      const trunkGeom = new THREE.TubeGeometry(trunkCurve, 10, 0.21 * sp.scale, 6, false);

      // 3 gnarled twisted wind-swept limbs branching from upper trunk
      const limbGeoms: THREE.BufferGeometry[] = [];
      const canopyPuffs: Array<{ pos: [number, number, number]; scale: [number, number, number]; dark: boolean }> = [];

      const branchAnchors = [0.58, 0.76, 0.94];
      branchAnchors.forEach((tAnchor, bi) => {
        const origin = trunkCurve.getPoint(tAnchor);
        const dirAngle = (bi - 1) * 0.95 + (rng() - 0.5) * 0.4;
        const reach = (1.4 + rng() * 0.85) * sp.scale;
        const mid = new THREE.Vector3(
          origin.x + Math.cos(dirAngle) * reach * 0.55 + 0.35 * sp.scale,
          origin.y + (0.25 + rng() * 0.3) * sp.scale,
          origin.z + Math.sin(dirAngle) * reach * 0.55
        );
        const tip = new THREE.Vector3(
          origin.x + Math.cos(dirAngle) * reach + 0.65 * sp.scale,
          origin.y + (0.35 + rng() * 0.42) * sp.scale,
          origin.z + Math.sin(dirAngle) * reach
        );
        const bCurve = new THREE.CatmullRomCurve3([origin, mid, tip]);
        limbGeoms.push(new THREE.TubeGeometry(bCurve, 6, 0.085 * sp.scale, 5, false));

        // Layered windswept flattened dark pine/oak foliage clusters at branch tips
        canopyPuffs.push({
          pos: [tip.x, tip.y + 0.14 * sp.scale, tip.z],
          scale: [(1.15 + rng() * 0.45) * sp.scale, (0.34 + rng() * 0.14) * sp.scale, (0.85 + rng() * 0.32) * sp.scale],
          dark: bi % 2 === 0,
        });
        canopyPuffs.push({
          pos: [tip.x + 0.42 * sp.scale, tip.y + 0.24 * sp.scale, tip.z + (rng() - 0.5) * 0.35],
          scale: [(0.82 + rng() * 0.3) * sp.scale, (0.26 + rng() * 0.1) * sp.scale, (0.65 + rng() * 0.25) * sp.scale],
          dark: bi % 2 !== 0,
        });
      });

      // Crown windswept canopy pad
      const crown = trunkCurve.getPoint(1.0);
      canopyPuffs.push({
        pos: [crown.x + 0.3 * sp.scale, crown.y + 0.18 * sp.scale, crown.z],
        scale: [1.35 * sp.scale, 0.38 * sp.scale, 0.95 * sp.scale],
        dark: false,
      });

      const mergedWood = mergeBufferGeometries([trunkGeom, ...limbGeoms]);
      trunkGeom.dispose();
      limbGeoms.forEach((g) => g.dispose());

      return {
        x: sp.x,
        y,
        z: sp.z,
        leanYaw: sp.leanYaw,
        seed: sp.seed,
        woodGeom: mergedWood,
        canopyPuffs,
      };
    });

    return { trees: built, barkMat: bMat, canopyDarkMat: cDark, canopyMidMat: cMid };
  }, []);

  useEffect(() => {
    return () => {
      trees.forEach((t) => t.woodGeom.dispose());
      barkMat.dispose();
      canopyDarkMat.dispose();
      canopyMidMat.dispose();
    };
  }, [trees, barkMat, canopyDarkMat, canopyMidMat]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    for (let i = 0; i < trees.length; i++) {
      const g = canopyRefs.current[i];
      if (!g) continue;
      const seed = trees[i].seed;
      g.rotation.z = Math.sin(t * 2.1 + seed) * 0.045 + Math.sin(t * 4.3 + seed * 0.5) * 0.018;
      g.rotation.x = Math.cos(t * 1.7 + seed) * 0.025;
    }
  });

  return (
    <group>
      {trees.map((tr, idx) => (
        <group key={idx} position={[tr.x, tr.y, tr.z]} rotation={[0, tr.leanYaw, 0]}>
          <mesh geometry={tr.woodGeom} material={barkMat} castShadow receiveShadow />
          <group
            ref={(el) => {
              canopyRefs.current[idx] = el;
            }}
          >
            {tr.canopyPuffs.map((pf, pi) => (
              <mesh
                key={pi}
                position={pf.pos}
                scale={pf.scale}
                material={pf.dark ? canopyDarkMat : canopyMidMat}
                castShadow
                receiveShadow
              >
                <dodecahedronGeometry args={[1, 1]} />
              </mesh>
            ))}
          </group>
        </group>
      ))}
    </group>
  );
};

/**
 * Crumbling Breton Dry-Stone Walls (murets) & Ruined 14th-Century Wayside Celtic Cross (calvaire)
 * lining the muddy footpath up toward the Menhir and Chapel terrace.
 */
const MedievalPathProps: React.FC<{ outlineMat: THREE.MeshBasicMaterial }> = ({ outlineMat }) => {
  const { muretStones, calvairePos, stoneMat, darkStoneMat, mossStoneMat } = useMemo(() => {
    const rng = createRng(6217);
    const stones: Array<{
      x: number;
      y: number;
      z: number;
      sx: number;
      sy: number;
      sz: number;
      ry: number;
      moss: boolean;
    }> = [];

    const buildMuretRun = (x0: number, z0: number, x1: number, z1: number, segs: number) => {
      const yaw = Math.atan2(x1 - x0, z1 - z0);
      for (let i = 0; i < segs; i++) {
        // Leave occasional weathered crumbled gaps
        if (i === Math.floor(segs * 0.55) && rng() > 0.35) continue;
        const u = i / Math.max(1, segs - 1);
        const bx = x0 + (x1 - x0) * u;
        const bz = z0 + (z1 - z0) * u;
        const by = getTerrainHeight(bx, bz);
        const courses = i === 0 || i === segs - 1 ? 2 : 2 + (rng() > 0.4 ? 1 : 0);
        for (let c = 0; c < courses; c++) {
          stones.push({
            x: bx + (rng() - 0.5) * 0.14,
            y: by + 0.14 + c * 0.25,
            z: bz + (rng() - 0.5) * 0.14,
            sx: 0.44 + rng() * 0.22,
            sy: 0.24 + rng() * 0.08,
            sz: 0.62 + rng() * 0.26,
            ry: yaw + (rng() - 0.5) * 0.24,
            moss: c === courses - 1 && rng() > 0.35,
          });
        }
      }
    };

    // Crumbling dry-stone wall bordering the coastal cliff path up toward the Menhir
    buildMuretRun(-18.2, 21.8, -22.2, 16.5, 9);
    // Low dry-stone enclosure bordering the Chapel headland approach
    buildMuretRun(21.4, -13.6, 25.6, -15.8, 7);

    const cx = -10.2;
    const cz = 20.8;
    const cy = getTerrainHeight(cx, cz);

    return {
      muretStones: stones,
      calvairePos: [cx, cy, cz] as [number, number, number],
      stoneMat: createBdToonMaterial('#676f6e', { textureKind: 'granite', textureRepeat: 2 }),
      darkStoneMat: createBdToonMaterial('#4d5557', { textureKind: 'granite', textureRepeat: 2 }),
      mossStoneMat: createBdToonMaterial('#56634b', { textureKind: 'granite', textureRepeat: 2 }),
    };
  }, []);

  useEffect(() => {
    return () => {
      stoneMat.dispose();
      darkStoneMat.dispose();
      mossStoneMat.dispose();
    };
  }, [stoneMat, darkStoneMat, mossStoneMat]);

  return (
    <group>
      {/* Crumbling Breton dry-stone boundary walls (murets) */}
      {muretStones.map((st, idx) => (
        <mesh
          key={idx}
          position={[st.x, st.y, st.z]}
          rotation={[0, st.ry, 0]}
          material={st.moss ? mossStoneMat : idx % 2 === 0 ? stoneMat : darkStoneMat}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[st.sx, st.sy, st.sz]} />
        </mesh>
      ))}

      {/* Ruined 14th-Century Breton Wayside Celtic Cross (Calvaire) beside the trail fork */}
      <group position={calvairePos} rotation={[0.04, 0.52, -0.05]}>
        {/* Stepped mossy granite pedestal */}
        <mesh position={[0, 0.12, 0]} material={darkStoneMat} castShadow receiveShadow>
          <boxGeometry args={[1.18, 0.28, 1.18]} />
        </mesh>
        <mesh position={[0, 0.38, 0]} material={mossStoneMat} castShadow receiveShadow>
          <boxGeometry args={[0.78, 0.28, 0.78]} />
        </mesh>
        {/* Octagonal weathered granite shaft */}
        <mesh position={[0, 1.38, 0]} material={stoneMat} castShadow receiveShadow>
          <cylinderGeometry args={[0.11, 0.16, 1.85, 6]} />
        </mesh>
        <mesh position={[0, 1.38, 0]} material={outlineMat} scale={[1.05, 1.01, 1.05]}>
          <cylinderGeometry args={[0.11, 0.16, 1.85, 6]} />
        </mesh>
        {/* Carved Celtic wheel-cross arms */}
        <mesh position={[0, 2.02, 0]} material={stoneMat} castShadow>
          <boxGeometry args={[0.88, 0.16, 0.15]} />
        </mesh>
        <mesh position={[0, 2.02, 0]} material={stoneMat} castShadow>
          <torusGeometry args={[0.26, 0.055, 6, 14]} />
        </mesh>
      </group>
    </group>
  );
};

/**
 * Half-Buried Wooden Shipwreck Ribs, Broken Keel & Weathered Barrels on the Southern Pebble Beach.
 */
const BeachShipwreck: React.FC = () => {
  const bx = -4.2;
  const bz = 23.8;
  const by = useMemo(() => getTerrainHeight(bx, bz), [bx, bz]);

  const { ribGeoms, woodMat, darkWoodMat, ironMat, ropeMat } = useMemo(() => {
    const ribs: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const zOff = (i - 2.5) * 0.58;
      const spread = 1.05 - Math.abs(i - 2.5) * 0.14;
      const h = 1.15 - Math.abs(i - 2.5) * 0.14;
      // Left & right curved oak hull ribs protruding from wet beach shingle
      for (const side of [-1, 1]) {
        const broken = i === 1 && side === 1 ? 0.58 : i === 4 && side === -1 ? 0.68 : 1.0;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, -0.18, zOff),
          new THREE.Vector3(side * spread * 0.72, 0.24 * broken, zOff),
          new THREE.Vector3(side * spread * 1.05, h * broken, zOff + side * 0.08),
        ]);
        ribs.push(new THREE.TubeGeometry(curve, 8, 0.068, 5, false));
      }
    }

    return {
      ribGeoms: ribs,
      woodMat: createBdToonMaterial('#4f3f32', { textureKind: 'wood', textureRepeat: [1, 2] }),
      darkWoodMat: createBdToonMaterial('#382c22', { textureKind: 'wood', textureRepeat: 2 }),
      ironMat: createBdToonMaterial('#252a2e'),
      ropeMat: createBdToonMaterial('#73654c'),
    };
  }, []);

  useEffect(() => {
    return () => {
      ribGeoms.forEach((g) => g.dispose());
      woodMat.dispose();
      darkWoodMat.dispose();
      ironMat.dispose();
      ropeMat.dispose();
    };
  }, [ribGeoms, woodMat, darkWoodMat, ironMat, ropeMat]);

  return (
    <group position={[bx, by - 0.06, bz]} rotation={[0.08, -0.68, -0.14]}>
      {/* Half-buried weathered oak keel beam */}
      <mesh position={[0, -0.05, 0]} material={darkWoodMat} castShadow receiveShadow>
        <boxGeometry args={[0.24, 0.26, 3.9]} />
      </mesh>
      {/* Broken curved oak shipwreck ribs */}
      {ribGeoms.map((g, i) => (
        <mesh key={i} geometry={g} material={i % 2 === 0 ? woodMat : darkWoodMat} castShadow receiveShadow />
      ))}
      {/* Broken side hull strake plank clinging to ribs */}
      <mesh position={[-0.95, 0.42, -0.3]} rotation={[0.06, 0.08, 0.34]} material={woodMat} castShadow>
        <boxGeometry args={[0.08, 0.28, 2.3]} />
      </mesh>
      {/* Washed-up weathered barrel & coiled mooring rope beside the wreck */}
      <group position={[1.55, 0.24, 0.95]} rotation={[1.25, 0.4, 0.3]}>
        <mesh material={darkWoodMat} castShadow receiveShadow>
          <cylinderGeometry args={[0.26, 0.28, 0.68, 9]} />
        </mesh>
        <mesh position={[0, 0.2, 0]} rotation={[Math.PI / 2, 0, 0]} material={ironMat}>
          <torusGeometry args={[0.275, 0.018, 5, 14]} />
        </mesh>
        <mesh position={[0, -0.2, 0]} rotation={[Math.PI / 2, 0, 0]} material={ironMat}>
          <torusGeometry args={[0.275, 0.018, 5, 14]} />
        </mesh>
      </group>
      <mesh position={[1.25, 0.08, -0.85]} rotation={[Math.PI / 2, 0, 0]} material={ropeMat}>
        <torusGeometry args={[0.28, 0.055, 6, 14]} />
      </mesh>
    </group>
  );
};

/**
 * Distant 14th-Century Breton Coastal Keep & Village Silhouette on the far headland (48, -36).
 */
const DistantCoastalKeep: React.FC = () => {
  const pennantRef = useRef<THREE.Mesh>(null);

  const mats = useMemo(
    () => ({
      rock: createBdToonMaterial('#384145', { textureKind: 'granite', textureRepeat: 2 }),
      stone: createBdToonMaterial('#5a6366', { textureKind: 'masonry', textureRepeat: [3, 2] }),
      darkStone: createBdToonMaterial('#454d51', { textureKind: 'masonry', textureRepeat: 2 }),
      roof: createBdToonMaterial('#2e373d'),
      banner: createBdToonMaterial('#63302b'),
      emberWindow: createBdToonMaterial('#e89635', {
        emissive: '#e89635',
        emissiveIntensity: 2.3,
      }),
    }),
    []
  );

  useEffect(() => {
    return () => {
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [mats]);

  useFrame(({ clock }) => {
    if (pennantRef.current) {
      pennantRef.current.rotation.y = Math.sin(clock.elapsedTime * 5.2) * 0.25;
    }
  });

  return (
    <group position={[48, 0, -36]} rotation={[0, -0.58, 0]}>
      <mesh position={[0, 3.2, 0]} material={mats.rock}>
        <cylinderGeometry args={[10.5, 16.5, 10.5, 9, 2]} />
      </mesh>
      <mesh position={[12.5, 1.5, 4.0]} material={mats.rock}>
        <cylinderGeometry args={[7.5, 12.0, 7.5, 8, 1]} />
      </mesh>

      <group position={[0, 8.2, 0]}>
        <mesh position={[0, 5.2, 0]} material={mats.stone}>
          <boxGeometry args={[6.4, 10.4, 6.4]} />
        </mesh>
        <mesh position={[0, 10.75, 0]} material={mats.darkStone}>
          <boxGeometry args={[7.0, 0.85, 7.0]} />
        </mesh>
        {[-2.4, 0, 2.4].map((mx, i) => (
          <React.Fragment key={i}>
            <mesh position={[mx, 11.45, 3.25]} material={mats.stone}>
              <boxGeometry args={[1.05, 0.85, 0.65]} />
            </mesh>
            <mesh position={[mx, 11.45, -3.25]} material={mats.stone}>
              <boxGeometry args={[1.05, 0.85, 0.65]} />
            </mesh>
          </React.Fragment>
        ))}
        <mesh position={[0, 13.0, 0]} material={mats.darkStone}>
          <cylinderGeometry args={[0.08, 0.1, 3.8, 5]} />
        </mesh>
        <mesh ref={pennantRef} position={[1.1, 14.3, 0]} material={mats.banner}>
          <boxGeometry args={[2.1, 0.62, 0.08]} />
        </mesh>
        <mesh position={[0, 7.0, 3.24]} material={mats.emberWindow}>
          <boxGeometry args={[0.55, 1.0, 0.1]} />
        </mesh>

        <mesh position={[-6.8, 2.2, 1.4]} material={mats.darkStone}>
          <boxGeometry args={[7.6, 5.2, 1.4]} />
        </mesh>
        <mesh position={[6.2, 2.0, 1.0]} material={mats.darkStone}>
          <boxGeometry args={[6.4, 4.8, 1.4]} />
        </mesh>

        {[
          [-9.8, 3.4, 1.5, 2.1, 7.8],
          [8.8, 3.0, 1.2, 1.9, 7.0],
          [-4.2, 4.0, -4.4, 1.75, 8.6],
        ].map(([tx, ty, tz, tr, th], idx) => (
          <group key={idx} position={[tx, ty, tz]}>
            <mesh material={mats.stone}>
              <cylinderGeometry args={[tr, tr * 1.08, th, 9]} />
            </mesh>
            <mesh position={[0, th * 0.5 + 1.4, 0]} material={mats.roof}>
              <coneGeometry args={[tr * 1.18, 2.9, 9]} />
            </mesh>
          </group>
        ))}
      </group>

      {[
        [10.2, 5.4, 3.4, 3.2, 2.5, 2.4, 0.2],
        [13.8, 5.1, 4.6, 2.8, 2.2, 2.2, -0.15],
        [12.0, 5.2, 1.0, 3.4, 2.4, 2.5, 0.45],
        [16.2, 4.8, 2.6, 2.6, 2.1, 2.1, 0.1],
        [8.4, 5.5, 5.8, 2.9, 2.3, 2.3, -0.35],
      ].map(([hx, hy, hz, hw, hh, hd, ry], idx) => (
        <group key={idx} position={[hx, hy, hz]} rotation={[0, ry, 0]}>
          <mesh position={[0, hh * 0.5, 0]} material={mats.darkStone}>
            <boxGeometry args={[hw, hh, hd]} />
          </mesh>
          <mesh position={[0, hh + 0.85, 0]} rotation={[0, Math.PI / 4, 0]} material={mats.roof}>
            <coneGeometry args={[Math.max(hw, hd) * 0.78, 1.9, 4]} />
          </mesh>
          {idx === 0 && (
            <mesh position={[0, hh * 0.55, hd * 0.52]} material={mats.emberWindow}>
              <boxGeometry args={[0.42, 0.55, 0.08]} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
};

/**
 * Weathered tarred oak pier built from PIERS config with warm amber beacon lantern piercing the rain.
 */
const WoodenPier: React.FC<{
  pier: PierBox;
  tipPos: { x: number; y: number; z: number };
  woodMat: THREE.MeshToonMaterial;
  darkWoodMat: THREE.MeshToonMaterial;
  ropeMat: THREE.MeshToonMaterial;
  ironMat: THREE.MeshToonMaterial;
  lanternGlowMat: THREE.MeshToonMaterial;
  outlineMat: THREE.MeshBasicMaterial;
}> = ({ pier, tipPos, woodMat, darkWoodMat, ropeMat, ironMat, lanternGlowMat, outlineMat }) => {
  const lanternLightRef = useRef<THREE.PointLight>(null);

  const lengthX = pier.maxX - pier.minX;
  const widthZ = pier.maxZ - pier.minZ;
  const centerX = (pier.minX + pier.maxX) * 0.5;
  const centerZ = (pier.minZ + pier.maxZ) * 0.5;

  const { planks, pilings, bollardPos, lanternPostPos } = useMemo(() => {
    const rng = createRng(pier.id === 'boarding' ? 17 : 43);
    const plankCount = Math.max(10, Math.round(lengthX / 0.42));
    const plankStep = lengthX / plankCount;
    const plankArr: Array<{ x: number; rotZ: number; rotY: number; zShift: number; dark: boolean }> =
      [];
    for (let i = 0; i < plankCount; i++) {
      plankArr.push({
        x: pier.minX + (i + 0.5) * plankStep,
        rotZ: (rng() - 0.5) * 0.025,
        rotY: (rng() - 0.5) * 0.03,
        zShift: (rng() - 0.5) * 0.08,
        dark: rng() > 0.62,
      });
    }

    const pilingCols = Math.max(3, Math.round(lengthX / 2.2) + 1);
    const pilingArr: Array<{ x: number; z: number; topY: number }> = [];
    for (let i = 0; i < pilingCols; i++) {
      const px = pier.minX + 0.35 + (i / (pilingCols - 1)) * (lengthX - 0.7);
      for (const side of [-1, 1]) {
        const pz = centerZ + side * (widthZ * 0.5 - 0.18);
        const isTip =
          (pier.id === 'boarding' && i === pilingCols - 1) || (pier.id === 'chapel' && i === 0);
        pilingArr.push({
          x: px,
          z: pz,
          topY: pier.deckY + (isTip ? 0.65 : 0.28 + rng() * 0.18),
        });
      }
    }

    const tipX = pier.id === 'boarding' ? pier.maxX - 0.25 : pier.minX + 0.25;
    const bPos: [number, number, number] = [tipX, pier.deckY, pier.maxZ - 0.32];
    const lPos: [number, number, number] = [
      tipX,
      pier.deckY,
      pier.id === 'boarding' ? pier.minZ + 0.25 : pier.minZ + 0.28,
    ];

    return { planks: plankArr, pilings: pilingArr, bollardPos: bPos, lanternPostPos: lPos };
  }, [pier, lengthX, widthZ, centerZ]);

  useFrame(({ clock }) => {
    if (lanternLightRef.current) {
      const t = clock.elapsedTime;
      const offset = pier.id === 'boarding' ? 0 : 2.3;
      lanternLightRef.current.intensity =
        9.6 + Math.sin(t * 6.5 + offset) * 0.9 + Math.sin(t * 13.0) * 0.4;
    }
  });

  const armDir = pier.id === 'boarding' ? 0.38 : -0.38;

  return (
    <group>
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[centerX, pier.deckY - 0.14, centerZ + side * (widthZ * 0.42)]}
          material={darkWoodMat}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[lengthX + 0.1, 0.22, 0.22]} />
        </mesh>
      ))}

      {planks.map((p, idx) => (
        <group
          key={idx}
          position={[p.x, pier.deckY - 0.04, centerZ + p.zShift]}
          rotation={[0, p.rotY, p.rotZ]}
        >
          <mesh material={p.dark ? darkWoodMat : woodMat} castShadow receiveShadow>
            <boxGeometry args={[0.35, 0.09, widthZ]} />
          </mesh>
        </group>
      ))}

      {pilings.map((pl, idx) => {
        const h = pl.topY + 3.8;
        const midY = pl.topY - h * 0.5;
        return (
          <mesh key={idx} position={[pl.x, midY, pl.z]} material={darkWoodMat} castShadow receiveShadow>
            <cylinderGeometry args={[0.14, 0.16, h, 7]} />
          </mesh>
        );
      })}

      <group position={bollardPos}>
        <mesh position={[0, 0.24, 0]} material={ironMat} castShadow>
          <cylinderGeometry args={[0.13, 0.17, 0.48, 8]} />
        </mesh>
        <mesh position={[0, 0.48, 0]} material={ironMat}>
          <cylinderGeometry args={[0.19, 0.15, 0.08, 8]} />
        </mesh>
        <group position={[pier.id === 'boarding' ? -0.45 : 0.45, 0.05, -0.15]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} material={ropeMat}>
            <torusGeometry args={[0.24, 0.055, 6, 14]} />
          </mesh>
          <mesh position={[0, 0.07, 0]} rotation={[Math.PI / 2, 0, 0.4]} material={ropeMat}>
            <torusGeometry args={[0.17, 0.05, 6, 12]} />
          </mesh>
        </group>
      </group>

      <group position={lanternPostPos}>
        <mesh position={[0, 1.18, 0]} material={darkWoodMat} castShadow>
          <cylinderGeometry args={[0.08, 0.11, 2.36, 7]} />
        </mesh>
        <mesh position={[0, 1.18, 0]} material={outlineMat} scale={[1.06, 1.005, 1.06]}>
          <cylinderGeometry args={[0.08, 0.11, 2.36, 7]} />
        </mesh>
        <mesh
          position={[armDir * 0.6, 2.22, 0]}
          rotation={[0, 0, pier.id === 'boarding' ? 0.12 : -0.12]}
          material={darkWoodMat}
        >
          <boxGeometry args={[0.72, 0.09, 0.09]} />
        </mesh>
        <group position={[armDir * 1.15, 1.92, 0]}>
          <mesh position={[0, 0.22, 0]} material={ironMat}>
            <cylinderGeometry args={[0.02, 0.02, 0.2, 5]} />
          </mesh>
          <mesh position={[0, 0.1, 0]} material={ironMat}>
            <coneGeometry args={[0.19, 0.16, 6]} />
          </mesh>
          <mesh position={[0, -0.06, 0]} material={lanternGlowMat}>
            <cylinderGeometry args={[0.12, 0.1, 0.24, 6]} />
          </mesh>
          <mesh position={[0, -0.2, 0]} material={ironMat}>
            <cylinderGeometry args={[0.14, 0.11, 0.07, 6]} />
          </mesh>
          <pointLight
            ref={lanternLightRef}
            position={[0, -0.04, 0]}
            color="#e89635"
            intensity={9.6}
            distance={18}
            decay={1.7}
          />
        </group>
      </group>
      <group position={[tipPos.x, tipPos.y, tipPos.z]} />
    </group>
  );
};

/**
 * Ancient asymmetric 4.6m Runic Menhir at WORLD_LANDMARKS.menhir.
 */
const RunicMenhir: React.FC<{
  outlineMat: THREE.MeshBasicMaterial;
}> = ({ outlineMat }) => {
  const menhirActivated = useGameStore((s) => s.menhirActivated);

  const runeMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const pointLightRef = useRef<THREE.PointLight>(null);
  const shockwaveRef = useRef<THREE.Mesh>(null);
  const skyBeamRef = useRef<THREE.Mesh>(null);
  const baseAuraRef = useRef<THREE.Mesh>(null);
  const moteRefs = useRef<Array<THREE.Mesh | null>>([]);
  const lastPulseTimerRef = useRef<number>(0);

  const baseY = useMemo(
    () => getTerrainHeight(WORLD_LANDMARKS.menhir.x, WORLD_LANDMARKS.menhir.z),
    []
  );

  const facingYaw = useMemo(
    () =>
      Math.atan2(
        WORLD_LANDMARKS.playerSpawn.x - WORLD_LANDMARKS.menhir.x,
        WORLD_LANDMARKS.playerSpawn.z - WORLD_LANDMARKS.menhir.z
      ),
    []
  );

  const { menhirGeom, plinthGeom, stoneMat, mossStoneMat, runeTexture, moteConfigs, moteMat } =
    useMemo(() => {
      const g = new THREE.CylinderGeometry(0.40, 1.16, 4.65, 8, 8, false);
      g.translate(0, 2.25, 0);
      const pos = g.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const cBase = new THREE.Color('#4b5558');
      const cMid = new THREE.Color('#646d6c');
      const cLit = new THREE.Color('#7c837d');
      const cMoss = new THREE.Color('#586849');
      const tmp = new THREE.Color();

      for (let i = 0; i < pos.count; i++) {
        let vx = pos.getX(i);
        let vy = pos.getY(i);
        let vz = pos.getZ(i);
        const hNorm = Math.max(0, Math.min(1, vy / 4.65));

        if (vz > 0.22) {
          vz *= 0.80;
        }
        const ang = Math.atan2(vz, vx);
        const asymLean = hNorm * 0.14;
        const tierStep =
          hNorm > 0.64 && hNorm < 0.78 ? 0.91 : hNorm > 0.30 && hNorm < 0.42 ? 1.06 : 1.0;
        const crag =
          1 + Math.sin(ang * 3 + hNorm * 3.5) * 0.13 + Math.cos(ang * 5 - hNorm * 2.3) * 0.07;
        vx = vx * crag * tierStep * 1.15 + asymLean;
        vz *= crag * tierStep * 0.85;
        if (hNorm > 0.85) {
          vy += Math.sin(ang * 2.0 + 0.9) * 0.28;
        }
        pos.setXYZ(i, vx, vy, vz);

        if (hNorm > 0.72) {
          tmp.copy(cLit).lerp(cMoss, Math.min(1, (hNorm - 0.72) / 0.24));
        } else if (hNorm > 0.30) {
          tmp.copy(cMid).lerp(cLit, (hNorm - 0.30) / 0.42);
        } else {
          tmp.copy(cBase).lerp(cMid, hNorm / 0.30);
        }
        colors[i * 3 + 0] = tmp.r;
        colors[i * 3 + 1] = tmp.g;
        colors[i * 3 + 2] = tmp.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const facetedMenhir = g.toNonIndexed();
      g.dispose();
      facetedMenhir.computeVertexNormals();

      const pGeom = new THREE.CylinderGeometry(1.42, 1.78, 0.44, 8, 1);
      pGeom.translate(0, 0.16, 0);

      const rng = createRng(3031);
      const motes = Array.from({ length: 12 }, (_, idx) => ({
        angle: (idx / 12) * Math.PI * 2,
        radius: 1.3 + rng() * 0.95,
        baseH: 0.7 + rng() * 3.4,
        speed: 0.32 + rng() * 0.36,
        bobSpeed: 0.95 + rng() * 1.0,
        scale: 0.032 + rng() * 0.032,
        phase: rng() * Math.PI * 2,
      }));

      return {
        menhirGeom: facetedMenhir,
        plinthGeom: pGeom,
        stoneMat: createBdToonMaterial('#ffffff', {
          vertexColors: true,
          textureKind: 'granite',
          textureRepeat: [2, 3],
          rimColor: '#769a98',
          rimStrength: 0.15,
        }),
        mossStoneMat: createBdToonMaterial('#4f5c4d', {
          textureKind: 'granite',
          textureRepeat: 2,
        }),
        runeTexture: createMenhirRuneTexture(),
        moteConfigs: motes,
        moteMat: new THREE.MeshBasicMaterial({
          color: '#64d4c8',
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      };
    }, []);

  useEffect(() => {
    return () => {
      menhirGeom.dispose();
      plinthGeom.dispose();
      stoneMat.dispose();
      mossStoneMat.dispose();
      runeTexture?.dispose();
      moteMat.dispose();
    };
  }, [menhirGeom, plinthGeom, stoneMat, mossStoneMat, runeTexture, moteMat]);

  useFrame(({ clock }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;

    if (runtimeState.menhirPulseTimer > 0) {
      if (
        lastPulseTimerRef.current > 0 &&
        Math.abs(runtimeState.menhirPulseTimer - lastPulseTimerRef.current) < 1e-6
      ) {
        runtimeState.menhirPulseTimer = Math.max(0, runtimeState.menhirPulseTimer - delta);
      }
    }
    lastPulseTimerRef.current = runtimeState.menhirPulseTimer;

    const pulseTimer = runtimeState.menhirPulseTimer;
    const isSurging = pulseTimer > 0;
    const surgeNorm = isSurging ? Math.min(1, pulseTimer / 4.5) : 0;

    const idlePulse = 0.75 + Math.sin(t * 1.8) * 0.18;
    const activePulse = 1.65 + Math.sin(t * 3.2) * 0.35;
    const emissiveStrength = isSurging
      ? 3.2 + Math.sin(t * 13.0) * 0.65
      : menhirActivated
      ? activePulse
      : idlePulse;

    if (runeMatRef.current) {
      runeMatRef.current.emissiveIntensity = emissiveStrength;
    }
    if (pointLightRef.current) {
      pointLightRef.current.intensity = isSurging
        ? 16.0 * (0.4 + 0.6 * surgeNorm)
        : menhirActivated
        ? 6.2 + Math.sin(t * 2.8) * 1.1
        : 2.4 + Math.sin(t * 1.8) * 0.5;
    }

    const orbitMult = isSurging ? 2.4 : menhirActivated ? 1.35 : 0.75;
    moteMat.opacity = isSurging ? 0.85 : menhirActivated ? 0.62 : 0.36;
    for (let i = 0; i < moteConfigs.length; i++) {
      const mesh = moteRefs.current[i];
      if (!mesh) continue;
      const m = moteConfigs[i];
      const a = m.angle + t * m.speed * orbitMult;
      const r = m.radius + Math.sin(t * 0.85 + m.phase) * 0.2;
      const y = m.baseH + Math.sin(t * m.bobSpeed + m.phase) * 0.3 + (isSurging ? 0.55 : 0);
      mesh.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      mesh.rotation.y = t * 1.6 + m.phase;
      const s = m.scale * (0.85 + Math.sin(t * 2.6 + m.phase) * 0.22) * (isSurging ? 1.35 : 1.0);
      mesh.scale.setScalar(s);
    }

    if (shockwaveRef.current) {
      shockwaveRef.current.visible = isSurging;
      if (isSurging) {
        const progress = 1 - surgeNorm;
        const waveCycle = (progress * 2.2) % 1;
        const ringScale = 1.2 + waveCycle * 13.0;
        shockwaveRef.current.scale.set(ringScale, ringScale, 1);
        const mat = shockwaveRef.current.material as THREE.MeshBasicMaterial;
        mat.opacity = (1 - waveCycle) * 0.68 * Math.min(1, surgeNorm * 2.5);
      }
    }

    if (skyBeamRef.current) {
      skyBeamRef.current.visible = isSurging;
      if (isSurging) {
        const beamWidth = 0.58 + Math.sin(t * 10.0) * 0.12;
        skyBeamRef.current.scale.set(beamWidth, 1, beamWidth);
        skyBeamRef.current.rotation.y = t * 1.0;
        const mat = skyBeamRef.current.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.min(0.52, surgeNorm * 0.72);
      }
    }

    if (baseAuraRef.current) {
      baseAuraRef.current.visible = menhirActivated || isSurging;
      if (menhirActivated || isSurging) {
        baseAuraRef.current.rotation.z = t * 0.3;
        const mat = baseAuraRef.current.material as THREE.MeshBasicMaterial;
        mat.opacity = isSurging ? 0.45 : 0.20 + Math.sin(t * 2.2) * 0.06;
      }
    }
  });

  return (
    <group
      position={[WORLD_LANDMARKS.menhir.x, baseY - 0.12, WORLD_LANDMARKS.menhir.z]}
      rotation={[0, facingYaw, 0]}
    >
      <mesh geometry={menhirGeom} material={stoneMat} castShadow receiveShadow />
      <mesh geometry={menhirGeom} material={outlineMat} scale={[1.018, 1.008, 1.018]} />
      <mesh geometry={plinthGeom} material={mossStoneMat} castShadow receiveShadow />

      <mesh position={[0.04, 2.38, 0.78]} rotation={[-0.12, 0, 0]}>
        <planeGeometry args={[1.2, 2.46]} />
        <meshStandardMaterial
          ref={runeMatRef}
          {...(runeTexture ? { map: runeTexture, emissiveMap: runeTexture } : {})}
          color="#6ad4ca"
          emissive="#4fc2b8"
          emissiveIntensity={0.8}
          transparent
          alphaTest={0.08}
          depthWrite={false}
          roughness={0.45}
        />
      </mesh>

      {[
        [-1.38, 0.26, 0.62, 0.56, 0.75],
        [1.42, 0.22, 0.45, 0.48, 0.70],
        [-1.08, 0.22, -1.04, 0.52, 0.72],
        [1.12, 0.26, -0.96, 0.62, 0.82],
        [0.05, 0.18, -1.52, 0.54, 0.66],
      ].map(([bx, by, bz, r, sy], i) => (
        <mesh
          key={i}
          position={[bx, by, bz]}
          rotation={[i * 0.3, i * 1.15, 0]}
          scale={[1.18, sy, 0.96]}
          material={mossStoneMat}
          castShadow
          receiveShadow
        >
          <dodecahedronGeometry args={[r, 0]} />
        </mesh>
      ))}

      {moteConfigs.map((_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            moteRefs.current[i] = el;
          }}
          material={moteMat}
        >
          <octahedronGeometry args={[1, 0]} />
        </mesh>
      ))}

      <pointLight
        ref={pointLightRef}
        position={[0, 2.5, 1.5]}
        color="#4fc2b8"
        intensity={2.4}
        distance={16}
        decay={1.7}
      />

      <mesh ref={baseAuraRef} position={[0, 0.22, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[1.85, 2.32, 28]} />
        <meshBasicMaterial
          color="#4fc2b8"
          transparent
          opacity={0.2}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      <mesh ref={shockwaveRef} position={[0, 0.35, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.82, 1.0, 32]} />
        <meshBasicMaterial
          color="#64dcd0"
          transparent
          opacity={0.68}
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      <mesh ref={skyBeamRef} position={[0, 19.5, 0]} visible={false}>
        <cylinderGeometry args={[0.52, 1.2, 39, 14, 1, true]} />
        <meshBasicMaterial
          color="#4fc2b8"
          transparent
          opacity={0.48}
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
};

/**
 * Monumental Irregular Mossy Breton Dolmen at WORLD_LANDMARKS.spectralBreach (V4):
 * Directly modeled after dolmen-combat.jpeg — irregular angled polygonal granite megalith boulders
 * supporting a massive rough-hewn tilted wedge-shaped mossy capstone slab, gripped by twisted
 * gnarled oak roots climbing the stones, subtle recessed cyan runes & low swirling grave mist.
 */
const SpectralBreachDolmen: React.FC<{
  outlineMat: THREE.MeshBasicMaterial;
}> = ({ outlineMat }) => {
  const breach = WORLD_LANDMARKS.spectralBreach;
  const baseY = useMemo(() => getTerrainHeight(breach.x, breach.z), [breach.x, breach.z]);

  const graveMistRefs = useRef<Array<THREE.Mesh | null>>([]);
  const breachLightRef = useRef<THREE.PointLight>(null);
  const wispRefs = useRef<Array<THREE.Mesh | null>>([]);

  const {
    leftPillarGeom,
    rightPillarGeom,
    capstoneGeom,
    rootsGeom,
    stoneMat,
    darkStoneMat,
    rootBarkMat,
    runeTexture,
    graveMistMats,
    wispMat,
    wisps,
  } = useMemo(() => {
    // Organic rough-hewn polygonal monolith builder (NOT a boxy cube!)
    const sculptIrregularBoulder = (
      rx: number,
      ry: number,
      rz: number,
      seed: number,
      mossStart: number,
      wedgeSlope = 0
    ) => {
      const g = new THREE.IcosahedronGeometry(1.0, 2);
      const pos = g.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      const cDark = new THREE.Color('#3f484c');
      const cMid = new THREE.Color('#5a6363');
      const cLit = new THREE.Color('#747b76');
      const cMoss = new THREE.Color('#526342');
      const tmp = new THREE.Color();

      for (let i = 0; i < pos.count; i++) {
        let vx = pos.getX(i);
        let vy = pos.getY(i);
        let vz = pos.getZ(i);

        const ang = Math.atan2(vz, vx);
        const facet = 1 + Math.sin(ang * 3 + seed) * 0.16 + Math.cos(vy * 3.4 - seed * 1.5) * 0.12;
        vx = vx * rx * facet;
        vz = vz * rz * facet;
        vy = vy * ry + vx * wedgeSlope;

        // Flatten bottom slightly so megaliths seat firmly & cleave angular granite planes
        if (vy < -ry * 0.72) vy = -ry * 0.72;
        vy += Math.round(vy * 2.2) * 0.04;
        pos.setXYZ(i, vx, vy, vz);

        const hNorm = Math.max(0, Math.min(1, (vy + ry) / (ry * 2)));
        if (hNorm > mossStart) {
          tmp.copy(cLit).lerp(cMoss, Math.min(1, (hNorm - mossStart) / (1 - mossStart)));
        } else if (hNorm > 0.28) {
          tmp.copy(cMid).lerp(cLit, (hNorm - 0.28) / 0.52);
        } else {
          tmp.copy(cDark).lerp(cMid, hNorm / 0.28);
        }
        cols[i * 3 + 0] = tmp.r;
        cols[i * 3 + 1] = tmp.g;
        cols[i * 3 + 2] = tmp.b;
      }

      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const faceted = g.toNonIndexed();
      g.dispose();
      faceted.computeVertexNormals();
      return faceted;
    };

    const leftP = sculptIrregularBoulder(0.88, 1.28, 0.92, 1.7, 0.68, 0.06);
    const rightP = sculptIrregularBoulder(0.95, 1.48, 0.96, 4.3, 0.66, -0.05);
    const cap = sculptIrregularBoulder(2.25, 0.74, 1.28, 8.9, 0.54, 0.14);

    // Twisted gnarled oak tree roots gripping & climbing over the ancient mossy dolmen stones
    const rootCurves = [
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-2.4, -0.1, 0.95),
        new THREE.Vector3(-1.75, 0.35, 0.65),
        new THREE.Vector3(-1.45, 1.12, 0.45),
        new THREE.Vector3(-1.12, 1.88, 0.38),
        new THREE.Vector3(-0.62, 2.38, 0.52),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-2.15, -0.08, -0.78),
        new THREE.Vector3(-1.62, 0.48, -0.58),
        new THREE.Vector3(-1.42, 1.38, -0.45),
        new THREE.Vector3(-1.05, 2.25, -0.25),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(2.45, -0.1, 0.75),
        new THREE.Vector3(1.88, 0.42, 0.52),
        new THREE.Vector3(1.55, 1.25, 0.48),
        new THREE.Vector3(1.18, 2.05, 0.32),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(2.1, -0.08, -0.92),
        new THREE.Vector3(1.6, 0.52, -0.68),
        new THREE.Vector3(1.32, 1.55, -0.52),
        new THREE.Vector3(0.75, 2.48, -0.42),
      ]),
    ];
    const rParts = rootCurves.map((c, idx) => new THREE.TubeGeometry(c, 12, idx % 2 === 0 ? 0.085 : 0.065, 5, false));
    const mergedRoots = mergeBufferGeometries(rParts);
    rParts.forEach((p) => p.dispose());

    const gMistMats = [
      createMistShaderMaterial(2.1, 0.34, '#60a8a2'),
      createMistShaderMaterial(5.4, 0.26, '#558788'),
      createMistShaderMaterial(8.7, 0.22, '#739a9a'),
    ];

    const rng = createRng(8841);
    const wispList = Array.from({ length: 8 }, (_, idx) => ({
      angle: (idx / 8) * Math.PI * 2,
      radius: 0.45 + rng() * 1.35,
      height: 0.25 + rng() * 1.65,
      speed: 0.48 + rng() * 0.45,
      phase: rng() * Math.PI * 2,
    }));

    return {
      leftPillarGeom: leftP,
      rightPillarGeom: rightP,
      capstoneGeom: cap,
      rootsGeom: mergedRoots,
      stoneMat: createBdToonMaterial('#ffffff', {
        vertexColors: true,
        textureKind: 'granite',
        textureRepeat: 2,
        rimColor: '#75a6a2',
        rimStrength: 0.18,
      }),
      darkStoneMat: createBdToonMaterial('#4d5658', {
        textureKind: 'granite',
        textureRepeat: 2,
      }),
      rootBarkMat: createBdToonMaterial('#352b22', {
        textureKind: 'wood',
        textureRepeat: [1, 3],
      }),
      runeTexture: createMenhirRuneTexture(),
      graveMistMats: gMistMats,
      wispMat: new THREE.MeshBasicMaterial({
        color: '#6ad8cc',
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      wisps: wispList,
    };
  }, []);

  useEffect(() => {
    return () => {
      leftPillarGeom.dispose();
      rightPillarGeom.dispose();
      capstoneGeom.dispose();
      rootsGeom.dispose();
      stoneMat.dispose();
      darkStoneMat.dispose();
      rootBarkMat.dispose();
      runeTexture?.dispose();
      graveMistMats.forEach((m) => m.dispose());
      wispMat.dispose();
    };
  }, [
    leftPillarGeom,
    rightPillarGeom,
    capstoneGeom,
    rootsGeom,
    stoneMat,
    darkStoneMat,
    rootBarkMat,
    runeTexture,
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
      breachLightRef.current.intensity = 3.4 + Math.sin(t * 2.1) * 0.65;
    }

    for (let i = 0; i < wisps.length; i++) {
      const m = wispRefs.current[i];
      if (!m) continue;
      const w = wisps[i];
      const a = w.angle + t * w.speed;
      const y = ((w.height + t * 0.32) % 1.9) + 0.18;
      const r = w.radius * (1.0 - y * 0.12);
      m.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      m.rotation.y = t * 1.5;
      const s = 0.038 * (1.0 - Math.abs(y - 1.0) * 0.35);
      m.scale.setScalar(Math.max(0.015, s));
    }
  });

  return (
    <group position={[breach.x, baseY - 0.08, breach.z]} rotation={[0, 0.58, 0]}>
      {/* Mossy broken threshold flagstones */}
      {[
        [0, 0.05, 0.2, 2.2, 1.6, 0.1],
        [-0.85, 0.04, 1.35, 1.15, 0.95, -0.25],
        [0.9, 0.04, 1.2, 1.25, 0.85, 0.35],
      ].map(([fx, fy, fz, fw, fd, ry], i) => (
        <mesh key={i} position={[fx, fy, fz]} rotation={[0, ry, 0]} material={darkStoneMat} receiveShadow>
          <boxGeometry args={[fw, 0.14, fd]} />
        </mesh>
      ))}

      {/* Left colossal leaning irregular granite boulder megalith */}
      <group position={[-1.34, 0.96, -0.08]} rotation={[0.06, 0.24, -0.16]}>
        <mesh geometry={leftPillarGeom} material={stoneMat} castShadow receiveShadow />
        <mesh geometry={leftPillarGeom} material={outlineMat} scale={[1.015, 1.012, 1.015]} />
      </group>

      {/* Right colossal leaning irregular granite boulder megalith + subtle etched runes */}
      <group position={[1.38, 1.14, 0.08]} rotation={[-0.04, -0.22, 0.13]}>
        <mesh geometry={rightPillarGeom} material={stoneMat} castShadow receiveShadow />
        <mesh geometry={rightPillarGeom} material={outlineMat} scale={[1.015, 1.012, 1.015]} />
        <mesh position={[-0.06, 0.05, 0.84]} rotation={[0, 0.06, 0]}>
          <planeGeometry args={[0.72, 1.44]} />
          <meshStandardMaterial
            {...(runeTexture ? { map: runeTexture, emissiveMap: runeTexture } : {})}
            color="#58b9b0"
            emissive="#4fc2b8"
            emissiveIntensity={0.68}
            transparent
            alphaTest={0.08}
            depthWrite={false}
            roughness={0.5}
          />
        </mesh>
      </group>

      {/* Colossal tilted wedge-shaped mossy granite capstone slab */}
      <group position={[0.08, 2.48, -0.02]} rotation={[0.09, -0.08, 0.18]}>
        <mesh geometry={capstoneGeom} material={stoneMat} castShadow receiveShadow />
        <mesh geometry={capstoneGeom} material={outlineMat} scale={[1.012, 1.018, 1.015]} />
      </group>

      {/* Twisted gnarled oak roots gripping the ancient mossy dolmen stones */}
      <mesh geometry={rootsGeom} material={rootBarkMat} castShadow receiveShadow />

      {/* Flanking ancient mossy fallen offering boulders */}
      {[
        [-2.42, 0.34, 0.65, 0.68, 0.56],
        [2.52, 0.38, 0.48, 0.74, 0.62],
        [-1.92, 0.28, -1.25, 0.58, 0.52],
        [2.02, 0.32, -1.18, 0.66, 0.56],
      ].map(([bx, by, bz, r, sy], idx) => (
        <mesh
          key={idx}
          position={[bx, by, bz]}
          rotation={[idx * 0.2, idx * 1.1, 0]}
          scale={[1.22, sy, 0.96]}
          material={darkStoneMat}
          castShadow
          receiveShadow
        >
          <dodecahedronGeometry args={[r, 0]} />
        </mesh>
      ))}

      {/* Low curling ghostly grave mist pooling softly under the dolmen arch */}
      <mesh
        ref={(el) => {
          graveMistRefs.current[0] = el;
        }}
        position={[0, 0.26, 0.2]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={graveMistMats[0]}
        renderOrder={4}
      >
        <planeGeometry args={[5.2, 4.8]} />
      </mesh>
      <mesh
        ref={(el) => {
          graveMistRefs.current[1] = el;
        }}
        position={[0, 0.68, 0.35]}
        rotation={[0, 0.22, 0]}
        material={graveMistMats[1]}
        renderOrder={4}
      >
        <planeGeometry args={[3.4, 1.65]} />
      </mesh>
      <mesh
        ref={(el) => {
          graveMistRefs.current[2] = el;
        }}
        position={[0, 0.55, -0.35]}
        rotation={[0, -0.45, 0]}
        material={graveMistMats[2]}
        renderOrder={4}
      >
        <planeGeometry args={[3.1, 1.45]} />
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
        position={[0, 1.15, 0.2]}
        color="#4fc2b8"
        intensity={3.4}
        distance={12}
        decay={1.9}
      />
    </group>
  );
};

/**
 * Grim Ruined 14th-Century Breton Chapel at WORLD_LANDMARKS.chapelCenter.
 */
const RuinedChapel: React.FC<{
  outlineMat: THREE.MeshBasicMaterial;
}> = ({ outlineMat }) => {
  const porchLightRef = useRef<THREE.PointLight>(null);
  const windowMatRef = useRef<THREE.MeshToonMaterial>(null);

  const chapelY = useMemo(
    () => getTerrainHeight(WORLD_LANDMARKS.chapelCenter.x, WORLD_LANDMARKS.chapelCenter.z),
    []
  );

  const facingYaw = useMemo(
    () =>
      Math.atan2(
        WORLD_LANDMARKS.yannPos.x - WORLD_LANDMARKS.chapelCenter.x,
        WORLD_LANDMARKS.yannPos.z - WORLD_LANDMARKS.chapelCenter.z
      ),
    []
  );

  const mats = useMemo(
    () => ({
      stone: createBdToonMaterial('#828986', {
        textureKind: 'masonry',
        textureRepeat: [3, 2],
        rimColor: '#909b9c',
        rimStrength: 0.14,
      }),
      darkStone: createBdToonMaterial('#5f6769', {
        textureKind: 'masonry',
        textureRepeat: [2, 2],
      }),
      mossFlagstone: createBdToonMaterial('#555e53', {
        textureKind: 'granite',
        textureRepeat: [3, 3],
      }),
      slateRoof: createBdToonMaterial('#38434a', {
        textureKind: 'granite',
        textureRepeat: [4, 2],
        rimColor: '#7b8a90',
        rimStrength: 0.16,
      }),
      timber: createBdToonMaterial('#4c3c2e', {
        textureKind: 'wood',
        textureRepeat: [2, 1],
      }),
      iron: createBdToonMaterial('#1c2124', {
        rimColor: '#6f7e85',
        rimStrength: 0.14,
      }),
      bronze: createBdToonMaterial('#635739'),
      doorGlow: createBdToonMaterial('#f7ba5c', {
        emissive: '#e89635',
        emissiveIntensity: 2.4,
      }),
      windowGlow: createBdToonMaterial('#eaa74b', {
        emissive: '#e89635',
        emissiveIntensity: 1.65,
      }),
    }),
    []
  );

  const { gableGeom, archCapGeom } = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(-2.35, 0);
    shape.lineTo(2.35, 0);
    shape.lineTo(0, 2.35);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.44, bevelEnabled: false });
    g.translate(0, 0, -0.22);

    const arch = new THREE.Shape();
    arch.moveTo(-0.34, 0);
    arch.quadraticCurveTo(-0.32, 0.36, 0, 0.52);
    arch.quadraticCurveTo(0.32, 0.36, 0.34, 0);
    arch.closePath();
    const aGeom = new THREE.ExtrudeGeometry(arch, { depth: 0.16, bevelEnabled: false });
    aGeom.translate(0, 0, -0.08);

    return { gableGeom: g, archCapGeom: aGeom };
  }, []);

  const stoneSteps = useMemo(() => {
    const steps: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    const startX = 20.0;
    const startZ = -16.6;
    const endX = 17.5;
    const endZ = -13.5;
    const count = 11;
    const stepYaw = Math.atan2(endX - startX, endZ - startZ);
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const sx = startX + (endX - startX) * t;
      const sz = startZ + (endZ - startZ) * t;
      const sy = getTerrainHeight(sx, sz);
      steps.push({ x: sx, y: sy, z: sz, rotY: stepYaw });
    }
    return steps;
  }, []);

  useEffect(() => {
    return () => {
      gableGeom.dispose();
      archCapGeom.dispose();
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [gableGeom, archCapGeom, mats]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const flicker = Math.sin(t * 4.9) * 1.4 + Math.cos(t * 9.7) * 0.55;
    if (porchLightRef.current) {
      porchLightRef.current.intensity = 14.5 + flicker;
    }
    if (windowMatRef.current) {
      windowMatRef.current.emissiveIntensity = 1.6 + Math.sin(t * 5.6 + 1.1) * 0.22;
    }
  });

  return (
    <group>
      <group
        position={[WORLD_LANDMARKS.chapelCenter.x, chapelY - 0.14, WORLD_LANDMARKS.chapelCenter.z]}
        rotation={[0, facingYaw, 0]}
      >
        <mesh position={[0, 0.04, 1.4]} material={mats.mossFlagstone} receiveShadow>
          <boxGeometry args={[7.4, 0.24, 11.4]} />
        </mesh>
        {[
          [-1.3, 0.17, 5.4, 1.5, 1.1],
          [0.9, 0.17, 5.6, 1.7, 1.2],
          [-0.2, 0.17, 6.7, 1.9, 1.1],
          [1.6, 0.17, 6.6, 1.2, 1.0],
        ].map(([fx, fy, fz, fw, fd], i) => (
          <mesh key={i} position={[fx, fy, fz]} material={mats.darkStone} receiveShadow>
            <boxGeometry args={[fw, 0.08, fd]} />
          </mesh>
        ))}

        <mesh position={[0, -0.35, 0]} material={mats.darkStone} receiveShadow>
          <boxGeometry args={[5.2, 1.1, 7.3]} />
        </mesh>

        <mesh position={[0, 1.7, 0]} material={mats.stone} castShadow receiveShadow>
          <boxGeometry args={[4.5, 3.4, 6.6]} />
        </mesh>
        <mesh position={[0, 1.7, 0]} material={outlineMat} scale={[1.012, 1.01, 1.008]}>
          <boxGeometry args={[4.5, 3.4, 6.6]} />
        </mesh>

        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 2.34, 3.36, 0]} material={mats.darkStone} castShadow>
            <boxGeometry args={[0.28, 0.22, 6.8]} />
          </mesh>
        ))}

        <mesh position={[0, 3.38, 3.12]} geometry={gableGeom} material={mats.stone} castShadow />
        <mesh position={[0, 3.38, -3.12]} geometry={gableGeom} material={mats.stone} castShadow />

        {[3.24, -3.24].map((gz, gi) => (
          <React.Fragment key={gi}>
            <mesh position={[-1.24, 4.62, gz]} rotation={[0, 0, Math.PI / 4]} material={mats.darkStone} castShadow>
              <boxGeometry args={[3.55, 0.24, 0.34]} />
            </mesh>
            <mesh position={[1.24, 4.62, gz]} rotation={[0, 0, -Math.PI / 4]} material={mats.darkStone} castShadow>
              <boxGeometry args={[3.55, 0.24, 0.34]} />
            </mesh>
          </React.Fragment>
        ))}

        {[-2.2, 0, 2.2].map((bz, idx) => (
          <React.Fragment key={idx}>
            {[-1, 1].map((side) => (
              <group key={side} position={[side * 2.42, 0, bz]}>
                <mesh position={[0, 0.9, 0]} material={mats.darkStone} castShadow receiveShadow>
                  <boxGeometry args={[0.62, 1.8, 0.64]} />
                </mesh>
                <mesh position={[-side * 0.08, 2.3, 0]} material={mats.stone} castShadow receiveShadow>
                  <boxGeometry args={[0.44, 1.15, 0.54]} />
                </mesh>
              </group>
            ))}
          </React.Fragment>
        ))}

        {[-1.1, 1.1].map((wz, idx) => (
          <React.Fragment key={idx}>
            {[-1, 1].map((side) => (
              <group
                key={side}
                position={[side * 2.27, 1.82, wz]}
                rotation={[0, side * (Math.PI / 2), 0]}
              >
                <mesh position={[0, -0.05, 0]} material={mats.darkStone}>
                  <boxGeometry args={[0.74, 1.38, 0.16]} />
                </mesh>
                <mesh position={[0, -0.78, 0.04]} material={mats.darkStone}>
                  <boxGeometry args={[0.86, 0.14, 0.24]} />
                </mesh>
                <mesh position={[0, 0.62, 0]} geometry={archCapGeom} material={mats.darkStone} />
                <mesh position={[0, -0.05, 0.06]}>
                  <boxGeometry args={[0.44, 1.16, 0.06]} />
                  <primitive
                    object={mats.windowGlow}
                    ref={idx === 0 && side === -1 ? windowMatRef : undefined}
                    attach="material"
                  />
                </mesh>
                <mesh
                  position={[0, 0.52, 0.06]}
                  geometry={archCapGeom}
                  material={mats.windowGlow}
                  scale={[0.68, 0.68, 0.45]}
                />
                <mesh position={[0, 0.08, 0.1]} material={mats.iron}>
                  <boxGeometry args={[0.05, 1.48, 0.04]} />
                </mesh>
                <mesh position={[0, 0.18, 0.1]} material={mats.iron}>
                  <boxGeometry args={[0.46, 0.048, 0.04]} />
                </mesh>
              </group>
            ))}
          </React.Fragment>
        ))}

        <group position={[1.28, 4.46, 0]} rotation={[0, 0, -Math.PI / 4]}>
          <mesh material={mats.slateRoof} castShadow receiveShadow>
            <boxGeometry args={[3.58, 0.22, 6.95]} />
          </mesh>
          {[-1.1, -0.35, 0.4, 1.15].map((sx, si) => (
            <mesh key={si} position={[sx, 0.13, 0]} material={mats.darkStone}>
              <boxGeometry args={[0.22, 0.05, 6.96]} />
            </mesh>
          ))}
        </group>

        <group position={[-1.28, 4.46, 1.25]} rotation={[0, 0, Math.PI / 4]}>
          <mesh material={mats.slateRoof} castShadow receiveShadow>
            <boxGeometry args={[3.58, 0.22, 4.45]} />
          </mesh>
          {[-1.1, -0.35, 0.4, 1.15].map((sx, si) => (
            <mesh key={si} position={[sx, 0.13, 0]} material={mats.darkStone}>
              <boxGeometry args={[0.22, 0.05, 4.46]} />
            </mesh>
          ))}
        </group>

        <mesh position={[0, 5.66, 0]} material={mats.timber} castShadow>
          <boxGeometry args={[0.26, 0.26, 6.85]} />
        </mesh>
        {[-1.35, -2.05, -2.75].map((rz, idx) => (
          <group key={idx} position={[-1.15, 4.45, rz]} rotation={[0, 0, Math.PI / 4]}>
            <mesh material={mats.timber} castShadow>
              <boxGeometry args={[idx === 1 ? 2.55 : 3.35, 0.15, 0.17]} />
            </mesh>
          </group>
        ))}

        <group position={[0, 5.7, 3.12]}>
          <mesh position={[0, 0.06, 0]} material={mats.darkStone} castShadow>
            <boxGeometry args={[1.95, 0.24, 0.68]} />
          </mesh>
          <mesh position={[-0.64, 0.92, 0]} material={mats.stone} castShadow>
            <boxGeometry args={[0.44, 1.85, 0.58]} />
          </mesh>
          <mesh position={[0.64, 0.92, 0]} material={mats.stone} castShadow>
            <boxGeometry args={[0.44, 1.85, 0.58]} />
          </mesh>
          <mesh position={[0, 1.92, 0]} material={mats.darkStone} castShadow>
            <boxGeometry args={[1.92, 0.34, 0.68]} />
          </mesh>
          <mesh position={[0, 2.58, 0]} rotation={[0, Math.PI / 4, 0]} material={mats.stone} castShadow>
            <coneGeometry args={[1.22, 1.15, 4]} />
          </mesh>
          <mesh position={[0, 1.32, 0]} material={mats.timber}>
            <boxGeometry args={[0.96, 0.14, 0.18]} />
          </mesh>
          <mesh position={[0, 0.94, 0]} material={mats.bronze} castShadow>
            <cylinderGeometry args={[0.14, 0.35, 0.6, 10]} />
          </mesh>
          <mesh position={[0, 0.6, 0]} material={mats.iron}>
            <sphereGeometry args={[0.072, 6, 6]} />
          </mesh>
          <mesh position={[0, 3.62, 0]} material={mats.iron} castShadow>
            <boxGeometry args={[0.11, 1.24, 0.11]} />
          </mesh>
          <mesh position={[0, 3.82, 0]} material={mats.iron} castShadow>
            <boxGeometry args={[0.74, 0.1, 0.1]} />
          </mesh>
          <mesh position={[0, 3.82, 0]} material={mats.iron}>
            <torusGeometry args={[0.22, 0.035, 6, 14]} />
          </mesh>
        </group>

        <group position={[0, 6.12, -3.12]}>
          <mesh material={mats.iron}>
            <boxGeometry args={[0.1, 0.82, 0.1]} />
          </mesh>
          <mesh position={[0, 0.15, 0]} material={mats.iron}>
            <boxGeometry args={[0.52, 0.09, 0.09]} />
          </mesh>
        </group>

        <group position={[0, 0, 3.76]}>
          <mesh position={[-0.95, 1.25, 0]} material={mats.stone} castShadow>
            <boxGeometry args={[0.5, 2.5, 1.18]} />
          </mesh>
          <mesh position={[0.95, 1.25, 0]} material={mats.stone} castShadow>
            <boxGeometry args={[0.5, 2.5, 1.18]} />
          </mesh>
          <mesh position={[-0.6, 2.78, 0.04]} rotation={[0, 0, Math.PI / 4.2]} material={mats.slateRoof} castShadow>
            <boxGeometry args={[1.68, 0.19, 1.48]} />
          </mesh>
          <mesh position={[0.6, 2.78, 0.04]} rotation={[0, 0, -Math.PI / 4.2]} material={mats.slateRoof} castShadow>
            <boxGeometry args={[1.68, 0.19, 1.48]} />
          </mesh>
          <mesh position={[0, 1.14, -0.22]} material={mats.doorGlow}>
            <boxGeometry args={[1.45, 2.26, 0.14]} />
          </mesh>
          <mesh position={[0, 2.28, 0.36]} material={mats.darkStone} castShadow>
            <boxGeometry args={[1.72, 0.3, 0.48]} />
          </mesh>
          <mesh position={[0, 2.48, 0.46]} material={mats.stone}>
            <boxGeometry args={[0.38, 0.38, 0.36]} />
          </mesh>
          <pointLight
            ref={porchLightRef}
            position={[0, 1.85, 1.1]}
            color="#e89635"
            intensity={14.5}
            distance={26}
            decay={1.55}
          />
        </group>
      </group>

      {stoneSteps.map((st, idx) => (
        <group key={idx} position={[st.x, st.y - 0.02, st.z]} rotation={[0, st.rotY, 0]}>
          <mesh material={mats.mossFlagstone} receiveShadow castShadow>
            <boxGeometry args={[1.82, 0.24, 0.56]} />
          </mesh>
          {idx % 2 === 0 && (
            <>
              <mesh position={[-0.98, 0.12, 0]} material={mats.darkStone} castShadow>
                <boxGeometry args={[0.26, 0.34, 0.44]} />
              </mesh>
              <mesh position={[0.98, 0.12, 0]} material={mats.darkStone} castShadow>
                <boxGeometry args={[0.26, 0.34, 0.44]} />
              </mesh>
            </>
          )}
        </group>
      ))}
    </group>
  );
};

/**
 * Authentic Medieval Open Sea Gate (Passe du Large) at WORLD_LANDMARKS.openSeaGate (V4):
 * ZERO floating neon rings! Built from two towering jagged twin granite reef-gate sea-pillars
 * crowned with wrought-iron medieval beacon braziers:
 * - Locked (!openSeaUnlocked): brooding low grey-cyan storm mist drifts between the unlit iron braziers.
 * - Unlocked (openSeaUnlocked): roaring warm amber fires ignite atop both twin sea-pillar braziers
 *   + bobbing timber beacon buoys guide the boat north into the Atlantic!
 */
const OpenSeaGate: React.FC<{
  outlineMat: THREE.MeshBasicMaterial;
}> = ({ outlineMat }) => {
  const openSeaUnlocked = useGameStore((s) => s.openSeaUnlocked);

  const flameRefs = useRef<Array<THREE.Mesh | null>>([]);
  const brazierLightsRef = useRef<Array<THREE.PointLight | null>>([]);
  const buoyRefs = useRef<Array<THREE.Group | null>>([]);

  const buoyPositions = useMemo(
    () => [
      { x: WORLD_LANDMARKS.openSeaGate.x - 4.4, z: -36.8 },
      { x: WORLD_LANDMARKS.openSeaGate.x + 4.4, z: -36.8 },
      { x: WORLD_LANDMARKS.openSeaGate.x - 4.8, z: -43.2 },
      { x: WORLD_LANDMARKS.openSeaGate.x + 4.8, z: -43.2 },
    ],
    []
  );

  const { leftPillarGeom, rightPillarGeom, pillarMat, lockMistMatA, lockMistMatB, woodMat, ironMat, flameMat, goldLanternMat } =
    useMemo(() => {
      const leftG = buildCraggySeaStackGeometry({
        x: 0,
        z: 0,
        radius: 2.35,
        height: 8.4,
        seed: 13.4,
      });
      const rightG = buildCraggySeaStackGeometry({
        x: 0,
        z: 0,
        radius: 2.45,
        height: 8.8,
        seed: 19.7,
      });

      return {
        leftPillarGeom: leftG,
        rightPillarGeom: rightG,
        pillarMat: createBdToonMaterial('#ffffff', {
          vertexColors: true,
          textureKind: 'granite',
          textureRepeat: 2,
          rimColor: '#728287',
          rimStrength: 0.16,
        }),
        lockMistMatA: createMistShaderMaterial(14.2, 0.36, '#627c82'),
        lockMistMatB: createMistShaderMaterial(19.8, 0.28, '#537378'),
        woodMat: createBdToonMaterial('#4f3f30', { textureKind: 'wood', textureRepeat: 1 }),
        ironMat: createBdToonMaterial('#1e2428', { rimColor: '#6b7b82', rimStrength: 0.14 }),
        flameMat: createBdToonMaterial('#ffbe52', {
          emissive: '#f28c24',
          emissiveIntensity: 3.2,
        }),
        goldLanternMat: createBdToonMaterial('#f5b456', {
          emissive: '#e89635',
          emissiveIntensity: 2.4,
        }),
      };
    }, []);

  useEffect(() => {
    return () => {
      leftPillarGeom.dispose();
      rightPillarGeom.dispose();
      pillarMat.dispose();
      lockMistMatA.dispose();
      lockMistMatB.dispose();
      woodMat.dispose();
      ironMat.dispose();
      flameMat.dispose();
      goldLanternMat.dispose();
    };
  }, [
    leftPillarGeom,
    rightPillarGeom,
    pillarMat,
    lockMistMatA,
    lockMistMatB,
    woodMat,
    ironMat,
    flameMat,
    goldLanternMat,
  ]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (!openSeaUnlocked) {
      lockMistMatA.uniforms.uTime.value = t;
      lockMistMatB.uniforms.uTime.value = t * 1.15;
    } else {
      for (let i = 0; i < 2; i++) {
        const fl = flameRefs.current[i];
        if (fl) {
          const s = 0.88 + Math.sin(t * 9.5 + i * 2.1) * 0.18 + Math.cos(t * 15.2 + i) * 0.08;
          fl.scale.set(0.95, s * 1.35, 0.95);
          fl.rotation.y = t * 2.2 + i;
        }
        const lt = brazierLightsRef.current[i];
        if (lt) {
          lt.intensity = 18.0 + Math.sin(t * 8.4 + i * 1.9) * 2.4;
        }
      }
      for (let i = 0; i < buoyPositions.length; i++) {
        const g = buoyRefs.current[i];
        if (!g) continue;
        const bp = buoyPositions[i];
        const wy = getWaveHeight(bp.x, bp.z, t);
        g.position.set(bp.x, wy + 0.05, bp.z);
        g.rotation.z = Math.sin(t * 1.8 + i * 1.4) * 0.14;
        g.rotation.x = Math.cos(t * 1.5 + i * 0.9) * 0.11;
      }
    }
  });

  const pillars: Array<{ x: number; h: number; geom: THREE.BufferGeometry }> = [
    { x: WORLD_LANDMARKS.openSeaGate.x - 6.8, h: 8.4, geom: leftPillarGeom },
    { x: WORLD_LANDMARKS.openSeaGate.x + 6.8, h: 8.8, geom: rightPillarGeom },
  ];

  return (
    <group>
      {/* Towering Twin Jagged Reef-Gate Sea-Pillars crowned with Wrought-Iron Beacon Braziers */}
      {pillars.map((pl, idx) => (
        <group key={idx} position={[pl.x, 0, -38.4]}>
          <mesh geometry={pl.geom} material={pillarMat} castShadow receiveShadow />
          <mesh geometry={pl.geom} material={outlineMat} scale={[1.015, 1.008, 1.015]} />

          {/* Medieval Wrought-Iron Beacon Brazier Cage atop each Sea-Pillar */}
          <group position={[0, pl.h + 0.1, 0]}>
            {/* Tripod iron legs */}
            {[0, 1, 2].map((li) => {
              const a = (li / 3) * Math.PI * 2;
              return (
                <mesh
                  key={li}
                  position={[Math.cos(a) * 0.45, 0.55, Math.sin(a) * 0.45]}
                  rotation={[Math.sin(a) * 0.22, 0, -Math.cos(a) * 0.22]}
                  material={ironMat}
                  castShadow
                >
                  <cylinderGeometry args={[0.06, 0.09, 1.35, 5]} />
                </mesh>
              );
            })}
            {/* Iron fire-basket bowl & cage rings */}
            <mesh position={[0, 1.15, 0]} material={ironMat} castShadow>
              <cylinderGeometry args={[0.72, 0.44, 0.55, 8]} />
            </mesh>
            <mesh position={[0, 1.55, 0]} rotation={[Math.PI / 2, 0, 0]} material={ironMat}>
              <torusGeometry args={[0.74, 0.05, 5, 12]} />
            </mesh>

            {/* Roaring Warm Amber Beacon Fire when Open Sea is Unlocked */}
            {openSeaUnlocked && (
              <group position={[0, 1.75, 0]}>
                <mesh
                  ref={(el) => {
                    flameRefs.current[idx] = el;
                  }}
                  material={flameMat}
                >
                  <coneGeometry args={[0.58, 1.45, 7]} />
                </mesh>
                <pointLight
                  ref={(el) => {
                    brazierLightsRef.current[idx] = el;
                  }}
                  position={[0, 0.65, 0]}
                  color="#ff9f38"
                  intensity={18}
                  distance={38}
                  decay={1.4}
                />
              </group>
            )}
          </group>
        </group>
      ))}

      {/* Locked State: Low Drifting Cold Storm-Mist Wall between the Twin Pillars (ZERO goofy neon rings!) */}
      {!openSeaUnlocked ? (
        <group position={[WORLD_LANDMARKS.openSeaGate.x, 0, -38.4]}>
          <mesh position={[0, 3.2, 0]} material={lockMistMatA} renderOrder={4}>
            <planeGeometry args={[14.5, 7.6]} />
          </mesh>
          <mesh position={[0, 2.2, 1.4]} material={lockMistMatB} renderOrder={4}>
            <planeGeometry args={[13.5, 5.4]} />
          </mesh>
        </group>
      ) : (
        <group>
          {buoyPositions.map((bp, idx) => (
            <group
              key={idx}
              ref={(el) => {
                buoyRefs.current[idx] = el;
              }}
              position={[bp.x, 0, bp.z]}
            >
              <mesh position={[0, 0.15, 0]} material={woodMat}>
                <cylinderGeometry args={[0.58, 0.42, 0.85, 8]} />
              </mesh>
              <mesh position={[0, 0.15, 0]} material={outlineMat} scale={[1.04, 1.02, 1.04]}>
                <cylinderGeometry args={[0.58, 0.42, 0.85, 8]} />
              </mesh>
              <mesh position={[0, 1.25, 0]} material={ironMat}>
                <cylinderGeometry args={[0.06, 0.14, 1.65, 6]} />
              </mesh>
              <mesh position={[0, 2.25, 0]} material={goldLanternMat}>
                <octahedronGeometry args={[0.32, 0]} />
              </mesh>
              <mesh position={[0, 2.6, 0]} material={ironMat}>
                <coneGeometry args={[0.36, 0.24, 6]} />
              </mesh>
              {idx < 2 && (
                <pointLight
                  position={[0, 2.35, 0]}
                  color="#e89635"
                  intensity={12}
                  distance={22}
                  decay={1.5}
                />
              )}
            </group>
          ))}
        </group>
      )}
    </group>
  );
};

/**
 * Heavy slanted wind-driven Finistère rain squall (720 streaks) + subtle slate-mist water ripples.
 */
const BretonStormRain: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const linesRef = useRef<THREE.LineSegments>(null);
  const splashRefs = useRef<Array<THREE.Mesh | null>>([]);

  const DROP_COUNT = 720;
  const SPLASH_COUNT = 22;
  const BOX_XZ = 36;
  const BOX_Y = 19;
  const WIND_X = 5.8;
  const WIND_Z = 1.6;
  const FALL_SPEED = 20.5;

  const { geometry, material, baseOffsets, splashData, splashGeom, splashMat } = useMemo(() => {
    const rng = createRng(991);
    const positions = new Float32Array(DROP_COUNT * 2 * 3);
    const offsets = new Float32Array(DROP_COUNT * 3);

    for (let i = 0; i < DROP_COUNT; i++) {
      const rx = (rng() - 0.5) * BOX_XZ;
      const ry = rng() * BOX_Y;
      const rz = (rng() - 0.5) * BOX_XZ;
      offsets[i * 3 + 0] = rx;
      offsets[i * 3 + 1] = ry;
      offsets[i * 3 + 2] = rz;

      const idx = i * 6;
      positions[idx + 0] = rx;
      positions[idx + 1] = ry;
      positions[idx + 2] = rz;
      positions[idx + 3] = rx + 0.30;
      positions[idx + 4] = ry - 1.12;
      positions[idx + 5] = rz + 0.08;
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const m = new THREE.LineBasicMaterial({
      color: '#a3b3b8',
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });

    const splashes = Array.from({ length: SPLASH_COUNT }, (_, idx) => ({
      ox: (rng() - 0.5) * 20,
      oz: (rng() - 0.5) * 20,
      phase: idx / SPLASH_COUNT + rng() * 0.25,
      speed: 1.8 + rng() * 0.9,
    }));

    const sGeom = new THREE.RingGeometry(0.085, 0.108, 14);
    sGeom.rotateX(-Math.PI / 2);
    const sMat = new THREE.MeshBasicMaterial({
      color: '#7a8c92',
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    return {
      geometry: g,
      material: m,
      baseOffsets: offsets,
      splashData: splashes,
      splashGeom: sGeom,
      splashMat: sMat,
    };
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
      splashGeom.dispose();
      splashMat.dispose();
    };
  }, [geometry, material, splashGeom, splashMat]);

  useFrame(({ clock }, rawDelta) => {
    if (!linesRef.current) return;
    const delta = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;

    const focusX = mode === 'BOAT' ? runtimeState.boat.x : runtimeState.player.x;
    const focusY = mode === 'BOAT' ? runtimeState.boat.y + 1.5 : runtimeState.player.y + 1.5;
    const focusZ = mode === 'BOAT' ? runtimeState.boat.z : runtimeState.player.z;

    const attr = geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const halfXZ = BOX_XZ * 0.5;

    for (let i = 0; i < DROP_COUNT; i++) {
      const oi = i * 3;
      let ox = baseOffsets[oi + 0] + WIND_X * delta;
      let oy = baseOffsets[oi + 1] - FALL_SPEED * delta;
      let oz = baseOffsets[oi + 2] + WIND_Z * delta;

      if (oy < 0) oy += BOX_Y;
      if (ox > halfXZ) ox -= BOX_XZ;
      if (ox < -halfXZ) ox += BOX_XZ;
      if (oz > halfXZ) oz -= BOX_XZ;
      if (oz < -halfXZ) oz += BOX_XZ;

      baseOffsets[oi + 0] = ox;
      baseOffsets[oi + 1] = oy;
      baseOffsets[oi + 2] = oz;

      const wx = focusX + ox;
      const wy = focusY - 3.2 + oy;
      const wz = focusZ + oz;

      const idx = i * 6;
      arr[idx + 0] = wx;
      arr[idx + 1] = wy;
      arr[idx + 2] = wz;
      arr[idx + 3] = wx + 0.30;
      arr[idx + 4] = wy - 1.12;
      arr[idx + 5] = wz + 0.08;
    }

    attr.needsUpdate = true;

    for (let i = 0; i < splashData.length; i++) {
      const m = splashRefs.current[i];
      if (!m) continue;
      const sp = splashData[i];
      const life = (t * sp.speed + sp.phase) % 1.0;
      const sx = focusX + sp.ox;
      const sz = focusZ + sp.oz;
      const groundY = getTerrainHeight(sx, sz);
      if (groundY > 1.15) {
        m.visible = false;
        continue;
      }
      const sy = groundY > 0.08 ? groundY + 0.04 : getWaveHeight(sx, sz, t) + 0.06;
      m.position.set(sx, sy, sz);
      const sc = 0.45 + life * 1.8;
      m.scale.set(sc, 1, sc);
      m.visible = life < 0.65;
    }
  });

  return (
    <group>
      <lineSegments ref={linesRef} geometry={geometry} material={material} frustumCulled={false} />
      {splashData.map((_, idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            splashRefs.current[idx] = el;
          }}
          geometry={splashGeom}
          material={splashMat}
          frustumCulled={false}
        />
      ))}
    </group>
  );
};

/**
 * Full "Crique de Crozon" V4 14th-Century Medieval Finistère Environment.
 */
export const CrozonCove: React.FC = () => {
  const skyDomeRef = useRef<THREE.Mesh>(null);
  const seaMatRef = useRef<THREE.ShaderMaterial>(null);
  const stormLightRef = useRef<THREE.DirectionalLight>(null);
  const horizonFlashLightRef = useRef<THREE.DirectionalLight>(null);
  const lightningValRef = useRef<number>(0);

  const foamRingRefs = useRef<Array<THREE.Mesh | null>>([]);
  const sprayPlumeRefs = useRef<Array<THREE.Mesh | null>>([]);
  const mistRefs = useRef<Array<THREE.Mesh | null>>([]);
  const windTimeUniformRef = useRef<{ value: number }>({ value: 0 });

  const heatherRef = useRef<THREE.InstancedMesh>(null);
  const gorseRef = useRef<THREE.InstancedMesh>(null);
  const grassRef = useRef<THREE.InstancedMesh>(null);
  const boulderRef = useRef<THREE.InstancedMesh>(null);
  const flagstoneRef = useRef<THREE.InstancedMesh>(null);

  const {
    skyMat,
    seaMat,
    terrainGeom,
    terrainMat,
    outlineMat,
    seaStackItems,
    sprayMat,
    woodMat,
    darkWoodMat,
    ropeMat,
    ironMat,
    pierLanternGlowMat,
    heatherMat,
    gorseMat,
    grassMat,
    boulderMat,
    flagstoneMat,
    heatherGeom,
    gorseGeom,
    grassGeom,
    boulderGeom,
    flagstoneGeom,
    mistConfigs,
    mistMaterials,
    foliageData,
  } = useMemo(() => {
    const outline = createInkOutlineMaterial('#0b0f11');

    const paintedSkyTex = createPaintedSkyTexture();
    const sMat = new THREE.MeshBasicMaterial({
      map: paintedSkyTex,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    // 1. High-Res Crozon Terrain Mesh + per-vertex `aTrail` attribute for world-space GLSL shader
    const tGeom = new THREE.PlaneGeometry(110, 110, 128, 128);
    tGeom.rotateX(-Math.PI / 2);
    const tPos = tGeom.attributes.position;
    const trailMask = new Float32Array(tPos.count);
    for (let i = 0; i < tPos.count; i++) {
      const vx = tPos.getX(i);
      const vz = tPos.getZ(i);
      const vy = getTerrainHeight(vx, vz);
      tPos.setY(i, vy);
      if (vy > 1.15) {
        const d = getDistanceToCliffTrail(vx, vz);
        const m = Math.max(0, 1 - d / 2.25);
        trailMask[i] = m * m;
      } else {
        trailMask[i] = 0;
      }
    }
    tGeom.setAttribute('aTrail', new THREE.BufferAttribute(trailMask, 1));
    tGeom.computeVertexNormals();

    // True Multi-Layer World-Space Painterly Breton Terrain Shader (ZERO polka-dots or tiling!)
    const tMat = createBretonTerrainMaterial();

    // 2. Multi-tiered craggy granite sea stacks + surf collars + crashing sea-spray plumes
    const stackMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'granite',
      textureRepeat: [2, 3],
      rimColor: '#75878d',
      rimStrength: 0.16,
    });
    const foamMat = new THREE.MeshBasicMaterial({
      color: '#cfd8d5',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const spMat = createMistShaderMaterial(31.4, 0.34, '#c5d2d4');

    const stacks = SEA_STACKS.map((stack) => ({
      stack,
      geom: buildCraggySeaStackGeometry(stack),
      foamGeom: buildFoamRingGeometry(stack.radius, stack.seed),
      mat: stackMat,
      foamMat,
    }));

    // 3. Low wind-bent coastal flora, jagged cliff ledges & flat trail flagstones
    const rng = createRng(2026);
    const heatherList: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [];
    const gorseList: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [];
    const grassList: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [];
    const boulderList: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number }> = [];
    const flagstoneList: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number }> = [];

    const isClearZone = (x: number, z: number, extraPad = 0) => {
      if (Math.hypot(x - WORLD_LANDMARKS.playerSpawn.x, z - WORLD_LANDMARKS.playerSpawn.z) < 3.4 + extraPad)
        return true;
      if (Math.hypot(x - WORLD_LANDMARKS.menhir.x, z - WORLD_LANDMARKS.menhir.z) < 4.6 + extraPad)
        return true;
      if (
        Math.hypot(x - WORLD_LANDMARKS.spectralBreach.x, z - WORLD_LANDMARKS.spectralBreach.z) <
        4.4 + extraPad
      )
        return true;
      if (Math.hypot(x - WORLD_LANDMARKS.chapelCenter.x, z - WORLD_LANDMARKS.chapelCenter.z) < 6.8 + extraPad)
        return true;
      if (Math.hypot(x - WORLD_LANDMARKS.yannPos.x, z - WORLD_LANDMARKS.yannPos.z) < 3.5 + extraPad)
        return true;
      if (Math.hypot(x - 18.4, z - -14.8) < 3.1 + extraPad) return true;
      // Keep beach shipwreck clear
      if (Math.hypot(x - -4.2, z - 23.8) < 3.2 + extraPad) return true;
      if (getDistanceToCliffTrail(x, z) < 1.35 + extraPad * 0.5) return true;
      for (const p of PIERS) {
        if (
          x >= p.minX - 1.5 - extraPad &&
          x <= p.maxX + 1.5 + extraPad &&
          z >= p.minZ - 1.5 - extraPad &&
          z <= p.maxZ + 1.5 + extraPad
        ) {
          return true;
        }
      }
      return false;
    };

    for (let i = 0; i < 720; i++) {
      const x = -39 + rng() * 78;
      const z = -34 + rng() * 68;
      if (isClearZone(x, z)) continue;
      const y = getTerrainHeight(x, z);
      if (y < 2.05 || y > 13.0) continue;

      const gx = Math.abs(getTerrainHeight(x + 0.6, z) - getTerrainHeight(x - 0.6, z));
      const gz = Math.abs(getTerrainHeight(x, z + 0.6) - getTerrainHeight(x, z - 0.6));
      if (gx + gz > 1.3) continue;

      const s = 0.72 + rng() * 0.68;
      const item = {
        x,
        y: y - 0.04,
        z,
        sx: s * (0.95 + rng() * 0.4),
        sy: s * (0.78 + rng() * 0.35),
        sz: s * (0.95 + rng() * 0.4),
        ry: rng() * Math.PI * 2,
      };

      const roll = rng();
      if (roll < 0.52) grassList.push(item);
      else if (roll < 0.78) gorseList.push(item);
      else heatherList.push(item);
    }

    for (let i = 0; i < 230; i++) {
      const x = -36 + rng() * 72;
      const z = -32 + rng() * 64;
      if (isClearZone(x, z, 0.7)) continue;
      const y = getTerrainHeight(x, z);
      if (y < -0.15 || y > 10.5) continue;
      const onShoreOrEdge = y < 2.0 || y > 4.4;
      if (!onShoreOrEdge && rng() > 0.25) continue;

      const s = 0.48 + rng() * 0.96;
      boulderList.push({
        x,
        y: y + s * 0.12,
        z,
        sx: s * (1.05 + rng() * 0.55),
        sy: s * (0.52 + rng() * 0.38),
        sz: s * (0.95 + rng() * 0.5),
        rx: (rng() - 0.5) * 0.28,
        ry: rng() * Math.PI * 2,
        rz: (rng() - 0.5) * 0.28,
      });
    }

    for (let seg = 0; seg < TRAIL_POINTS.length - 1; seg++) {
      const [ax, az] = TRAIL_POINTS[seg];
      const [bx, bz] = TRAIL_POINTS[seg + 1];
      const steps = 4;
      for (let k = 0; k < steps; k++) {
        const u = (k + 0.3 + rng() * 0.4) / steps;
        const fx = ax + (bx - ax) * u + (rng() - 0.5) * 0.95;
        const fz = az + (bz - az) * u + (rng() - 0.5) * 0.95;
        const fy = getTerrainHeight(fx, fz);
        if (fy < 1.3) continue;
        const hx = getTerrainHeight(fx + 0.4, fz) - getTerrainHeight(fx - 0.4, fz);
        const hz = getTerrainHeight(fx, fz + 0.4) - getTerrainHeight(fx, fz - 0.4);
        flagstoneList.push({
          x: fx,
          y: fy + 0.02,
          z: fz,
          sx: 0.65 + rng() * 0.55,
          sy: 0.12 + rng() * 0.06,
          sz: 0.55 + rng() * 0.45,
          rx: Math.atan2(hz, 0.8),
          ry: rng() * Math.PI * 2,
          rz: -Math.atan2(hx, 0.8),
        });
      }
    }

    const makeWindSwayMat = (swayAmp: number, cacheKey: string) => {
      const mat = createBdToonMaterial('#ffffff', {
        vertexColors: true,
        doubleSide: true,
        textureKind: 'none',
      });
      mat.customProgramCacheKey = () => cacheKey;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = windTimeUniformRef.current;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `
            #include <common>
            uniform float uWindTime;
            `
          )
          .replace(
            '#include <begin_vertex>',
            `
            #include <begin_vertex>
            float bladeFlex = clamp(position.y * 1.4, 0.0, 1.0);
            bladeFlex = bladeFlex * bladeFlex;
            vec3 instOrigin = vec3(0.0);
            #ifdef USE_INSTANCING
              instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
            #endif
            float gale = sin(uWindTime * 3.4 + instOrigin.x * 0.35 + instOrigin.z * 0.25) * ${swayAmp.toFixed(3)}
                       + sin(uWindTime * 6.2 + instOrigin.x * 0.75) * ${(swayAmp * 0.32).toFixed(3)}
                       + ${(swayAmp * 0.45).toFixed(3)};
            transformed.x += gale * bladeFlex;
            transformed.z += gale * 0.42 * bladeFlex;
            `
          );
      };
      return mat;
    };

    const mConfigs = [
      { pos: [-8, 1.2, 8] as [number, number, number], scale: [19, 6.2, 1] as [number, number, number], rotY: 0.25, speed: 0.38, seed: 1.1, op: 0.26 },
      { pos: [6, 1.4, -4] as [number, number, number], scale: [24, 7.4, 1] as [number, number, number], rotY: -0.35, speed: 0.32, seed: 2.4, op: 0.24 },
      { pos: [-15, 2.0, -12] as [number, number, number], scale: [22, 8.2, 1] as [number, number, number], rotY: 0.42, speed: 0.26, seed: 3.7, op: 0.30 },
      { pos: [16, 2.4, -10] as [number, number, number], scale: [19, 6.8, 1] as [number, number, number], rotY: -0.55, speed: 0.34, seed: 4.5, op: 0.24 },
      { pos: [-21, 5.8, 13] as [number, number, number], scale: [22, 7.2, 1] as [number, number, number], rotY: 0.65, speed: 0.24, seed: 5.2, op: 0.22 },
      { pos: [24, 5.4, -24] as [number, number, number], scale: [25, 8.5, 1] as [number, number, number], rotY: -0.75, speed: 0.22, seed: 6.1, op: 0.24 },
      { pos: [-3, 1.9, -26] as [number, number, number], scale: [28, 9.2, 1] as [number, number, number], rotY: 0.12, speed: 0.40, seed: 7.3, op: 0.28 },
      { pos: [26, 2.2, 8] as [number, number, number], scale: [24, 8.0, 1] as [number, number, number], rotY: -0.45, speed: 0.30, seed: 8.6, op: 0.26 },
      { pos: [-28, 7.2, -8] as [number, number, number], scale: [28, 9.5, 1] as [number, number, number], rotY: 0.85, speed: 0.24, seed: 9.2, op: 0.26 },
      { pos: [0, 3.0, -38] as [number, number, number], scale: [30, 10.0, 1] as [number, number, number], rotY: 0.05, speed: 0.32, seed: 10.4, op: 0.28 },
      { pos: [-12, 1.1, -6] as [number, number, number], scale: [18, 5.5, 1] as [number, number, number], rotY: 0.52, speed: 0.36, seed: 11.7, op: 0.24 },
      { pos: [14, 1.3, 4] as [number, number, number], scale: [20, 6.0, 1] as [number, number, number], rotY: -0.28, speed: 0.34, seed: 12.9, op: 0.22 },
    ];
    const mMats = mConfigs.map((cfg) => createMistShaderMaterial(cfg.seed, cfg.op, '#7b8b8e'));

    const fGeom = new THREE.CylinderGeometry(0.55, 0.62, 1.0, 6, 1);

    return {
      skyMat: sMat,
      seaMat: createBretonSeaShaderMaterial(),
      terrainGeom: tGeom,
      terrainMat: tMat,
      outlineMat: outline,
      seaStackItems: stacks,
      sprayMat: spMat,
      woodMat: createBdToonMaterial('#5c4b3c', { textureKind: 'wood', textureRepeat: [1, 2] }),
      darkWoodMat: createBdToonMaterial('#41352b', { textureKind: 'wood', textureRepeat: [2, 1] }),
      ropeMat: createBdToonMaterial('#827458', { textureKind: 'hatch', textureRepeat: 2 }),
      ironMat: createBdToonMaterial('#21272b', { rimColor: '#6d7c82', rimStrength: 0.14 }),
      pierLanternGlowMat: createBdToonMaterial('#f7ba5c', {
        emissive: '#e89635',
        emissiveIntensity: 2.5,
      }),
      heatherMat: makeWindSwayMat(0.08, 'bd-heather-wind-v4'),
      gorseMat: makeWindSwayMat(0.055, 'bd-gorse-wind-v4'),
      grassMat: makeWindSwayMat(0.18, 'bd-coastal-grass-wind-v4'),
      boulderMat: createBdToonMaterial('#ffffff', {
        vertexColors: true,
        textureKind: 'granite',
        textureRepeat: 2,
        rimColor: '#758285',
        rimStrength: 0.14,
      }),
      flagstoneMat: createBdToonMaterial('#687070', {
        textureKind: 'granite',
        textureRepeat: 1,
      }),
      heatherGeom: buildWildHeatherGeometry(),
      gorseGeom: buildGorseBrambleGeometry(),
      grassGeom: buildWindBentGrassGeometry(),
      boulderGeom: buildStratifiedBoulderGeometry(),
      flagstoneGeom: fGeom,
      mistConfigs: mConfigs,
      mistMaterials: mMats,
      foliageData: {
        heather: heatherList,
        gorse: gorseList,
        grass: grassList,
        boulders: boulderList,
        flagstones: flagstoneList,
      },
    };
  }, []);

  useEffect(() => {
    const dummy = new THREE.Object3D();

    if (heatherRef.current) {
      foliageData.heather.forEach((f, i) => {
        dummy.position.set(f.x, f.y, f.z);
        dummy.rotation.set(0, f.ry, 0);
        dummy.scale.set(f.sx, f.sy, f.sz);
        dummy.updateMatrix();
        heatherRef.current!.setMatrixAt(i, dummy.matrix);
      });
      heatherRef.current.instanceMatrix.needsUpdate = true;
    }

    if (gorseRef.current) {
      foliageData.gorse.forEach((f, i) => {
        dummy.position.set(f.x, f.y, f.z);
        dummy.rotation.set(0, f.ry, 0);
        dummy.scale.set(f.sx, f.sy, f.sz);
        dummy.updateMatrix();
        gorseRef.current!.setMatrixAt(i, dummy.matrix);
      });
      gorseRef.current.instanceMatrix.needsUpdate = true;
    }

    if (grassRef.current) {
      foliageData.grass.forEach((f, i) => {
        dummy.position.set(f.x, f.y, f.z);
        dummy.rotation.set(0, f.ry, 0);
        dummy.scale.set(f.sx, f.sy, f.sz);
        dummy.updateMatrix();
        grassRef.current!.setMatrixAt(i, dummy.matrix);
      });
      grassRef.current.instanceMatrix.needsUpdate = true;
    }

    if (boulderRef.current) {
      foliageData.boulders.forEach((b, i) => {
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(b.rx, b.ry, b.rz);
        dummy.scale.set(b.sx, b.sy, b.sz);
        dummy.updateMatrix();
        boulderRef.current!.setMatrixAt(i, dummy.matrix);
      });
      boulderRef.current.instanceMatrix.needsUpdate = true;
    }

    if (flagstoneRef.current) {
      foliageData.flagstones.forEach((s, i) => {
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(s.rx, s.ry, s.rz);
        dummy.scale.set(s.sx, s.sy, s.sz);
        dummy.updateMatrix();
        flagstoneRef.current!.setMatrixAt(i, dummy.matrix);
      });
      flagstoneRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [foliageData]);

  useEffect(() => {
    return () => {
      skyMat.dispose();
      seaMat.dispose();
      terrainGeom.dispose();
      terrainMat.dispose();
      sprayMat.dispose();
      woodMat.dispose();
      darkWoodMat.dispose();
      ropeMat.dispose();
      ironMat.dispose();
      pierLanternGlowMat.dispose();
      heatherMat.dispose();
      gorseMat.dispose();
      grassMat.dispose();
      boulderMat.dispose();
      flagstoneMat.dispose();
      heatherGeom.dispose();
      gorseGeom.dispose();
      grassGeom.dispose();
      boulderGeom.dispose();
      flagstoneGeom.dispose();
      mistMaterials.forEach((m) => m.dispose());
      const disposedMats = new Set<THREE.Material>();
      seaStackItems.forEach((item) => {
        item.geom.dispose();
        item.foamGeom.dispose();
        if (!disposedMats.has(item.mat)) {
          item.mat.dispose();
          disposedMats.add(item.mat);
        }
        if (!disposedMats.has(item.foamMat)) {
          item.foamMat.dispose();
          disposedMats.add(item.foamMat);
        }
      });
    };
  }, [
    skyMat,
    seaMat,
    terrainGeom,
    terrainMat,
    sprayMat,
    woodMat,
    darkWoodMat,
    ropeMat,
    ironMat,
    pierLanternGlowMat,
    heatherMat,
    gorseMat,
    grassMat,
    boulderMat,
    flagstoneMat,
    heatherGeom,
    gorseGeom,
    grassGeom,
    boulderGeom,
    flagstoneGeom,
    mistMaterials,
    seaStackItems,
  ]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    windTimeUniformRef.current.value = t;
    sprayMat.uniforms.uTime.value = t * 1.4;

    const cycle = t % 17.4;
    let flash = 0;
    if (cycle > 11.2 && cycle < 11.34) {
      flash = Math.sin(((cycle - 11.2) / 0.14) * Math.PI) * 0.72;
    } else if (cycle > 11.44 && cycle < 11.68) {
      flash = Math.sin(((cycle - 11.44) / 0.24) * Math.PI) * 1.0;
    }
    lightningValRef.current = flash;

    if (stormLightRef.current) {
      stormLightRef.current.intensity = 1.78 + flash * 0.55;
    }
    if (horizonFlashLightRef.current) {
      horizonFlashLightRef.current.intensity = 0.48 + flash * 1.25;
    }
    if (seaMatRef.current) {
      seaMatRef.current.uniforms.uTime.value = t;
      seaMatRef.current.uniforms.uLightning.value = flash;
    }
    if (skyDomeRef.current) {
      skyDomeRef.current.rotation.y = t * 0.0045;
    }

    // Animate sea-stack foam collars + rising crashing sea-spray plumes
    for (let i = 0; i < seaStackItems.length; i++) {
      const ring = foamRingRefs.current[i];
      const st = seaStackItems[i].stack;
      const swell = getWaveHeight(st.x, st.z, t);
      if (ring) {
        ring.position.y = 0.08 + swell * 0.45;
        const pulse = 1.0 + Math.sin(t * 2.5 + st.seed * 2.0) * 0.07;
        ring.scale.set(pulse, 1, pulse);
      }
      const plume = sprayPlumeRefs.current[i];
      if (plume) {
        const crash = (Math.sin(t * 1.9 + st.seed * 3.7) * 0.5 + 0.5);
        plume.position.y = 1.1 + crash * 1.55;
        const sc = 0.85 + crash * 0.45;
        plume.scale.set(st.radius * 2.1 * sc, 2.8 * sc, 1);
      }
    }

    for (let i = 0; i < mistConfigs.length; i++) {
      const cfg = mistConfigs[i];
      mistMaterials[i].uniforms.uTime.value = t;
      const mesh = mistRefs.current[i];
      if (mesh) {
        mesh.position.x = cfg.pos[0] + Math.sin(t * cfg.speed * 0.45 + cfg.seed) * 4.0;
        mesh.position.y = cfg.pos[1] + Math.cos(t * cfg.speed * 0.5 + cfg.seed) * 0.42;
      }
    }
  });

  return (
    <group>
      {/* Brooding 14th-Century Finistère Storm Sky & Dense Wet Coastal Fog */}
      <color attach="background" args={['#4b585d']} />
      <fog attach="fog" args={['#4b585d', 20, 96]} />

      <mesh ref={skyDomeRef} material={skyMat} renderOrder={-10}>
        <sphereGeometry args={[152, 32, 20]} />
      </mesh>

      {/* Heavy Drifting Storm Cloud Deck Overhead */}
      <StormCloudDeck lightningRef={lightningValRef} />

      {/* Subtle Volumetric Cloudbreak Light Shafts (God-Rays) */}
      <CloudbreakLightShafts />

      {/* Cold Storm Skylight + Distant Sheet-Lightning Rim + Grim Iron-Slate Hemisphere */}
      <directionalLight
        ref={stormLightRef}
        position={[-24, 40, 20]}
        color="#c6d1d4"
        intensity={1.78}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={4}
        shadow-camera-far={115}
        shadow-camera-left={-46}
        shadow-camera-right={46}
        shadow-camera-top={46}
        shadow-camera-bottom={-46}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      <directionalLight
        ref={horizonFlashLightRef}
        position={[34, 18, -36]}
        color="#aab6b2"
        intensity={0.48}
      />
      <hemisphereLight args={['#829298', '#343d40', 1.15]} />
      <ambientLight color="#526065" intensity={0.32} />

      {/* World-Space Multi-Layer Painterly Breton Terrain (ZERO polka-dots or UV stretching!) */}
      <mesh geometry={terrainGeom} material={terrainMat} receiveShadow />

      {/* Violent Stormy Atlantic Ocean */}
      <mesh position={[0, WATER_LEVEL, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[190, 190, 144, 144]} />
        <primitive object={seaMat} ref={seaMatRef} attach="material" />
      </mesh>

      {/* Multi-Tiered Craggy Granite Sea Stacks + Crashing Surf Collars + Rising Sea-Spray Plumes */}
      {seaStackItems.map(({ stack, geom, foamGeom, mat, foamMat }, idx) => (
        <group key={idx} position={[stack.x, 0, stack.z]}>
          <mesh geometry={geom} material={mat} castShadow receiveShadow />
          <mesh geometry={geom} material={outlineMat} scale={[1.015, 1.008, 1.015]} />
          <mesh
            ref={(el) => {
              foamRingRefs.current[idx] = el;
            }}
            position={[0, 0.08, 0]}
            geometry={foamGeom}
            material={foamMat}
          />
          {/* Crashing whitewater sea-spray mist plume billowing up from wave impact */}
          <mesh
            ref={(el) => {
              sprayPlumeRefs.current[idx] = el;
            }}
            position={[0, 1.4, stack.radius * 0.55]}
            rotation={[0, idx * 0.85, 0]}
            material={sprayMat}
            renderOrder={4}
          >
            <planeGeometry args={[1, 1]} />
          </mesh>
        </group>
      ))}

      {/* Instanced Low Wind-Bent Coastal Grass, Gnarled Gorse Brambles, Wild Heather, Jagged Ledges & Trail Flagstones */}
      {foliageData.heather.length > 0 && (
        <instancedMesh
          ref={heatherRef}
          args={[heatherGeom, heatherMat, foliageData.heather.length]}
          receiveShadow
        />
      )}
      {foliageData.gorse.length > 0 && (
        <instancedMesh
          ref={gorseRef}
          args={[gorseGeom, gorseMat, foliageData.gorse.length]}
          castShadow
          receiveShadow
        />
      )}
      {foliageData.grass.length > 0 && (
        <instancedMesh
          ref={grassRef}
          args={[grassGeom, grassMat, foliageData.grass.length]}
          receiveShadow
        />
      )}
      {foliageData.boulders.length > 0 && (
        <instancedMesh
          ref={boulderRef}
          args={[boulderGeom, boulderMat, foliageData.boulders.length]}
          castShadow
          receiveShadow
        />
      )}
      {foliageData.flagstones.length > 0 && (
        <instancedMesh
          ref={flagstoneRef}
          args={[flagstoneGeom, flagstoneMat, foliageData.flagstones.length]}
          receiveShadow
        />
      )}

      {/* Wind-Bent Gnarled Breton Coastal Pines & Twisted Oaks */}
      <BretonCoastalTrees />

      {/* Crumbling Dry-Stone Breton Walls (murets) & Wayside Celtic Cross (calvaire) */}
      <MedievalPathProps outlineMat={outlineMat} />

      {/* Half-Buried Wooden Shipwreck Ribs & Washed-Up Barrel on the Southern Pebble Beach */}
      <BeachShipwreck />

      {/* Two Weathered Dark Oak Piers with Amber Storm Lanterns */}
      {PIERS.map((pier) => (
        <WoodenPier
          key={pier.id}
          pier={pier}
          tipPos={
            pier.id === 'boarding'
              ? WORLD_LANDMARKS.boardingPierTip
              : WORLD_LANDMARKS.chapelPierTip
          }
          woodMat={woodMat}
          darkWoodMat={darkWoodMat}
          ropeMat={ropeMat}
          ironMat={ironMat}
          lanternGlowMat={pierLanternGlowMat}
          outlineMat={outlineMat}
        />
      ))}

      {/* Ancient Carved Runic Menhir on the Western Moorland Bluff */}
      <RunicMenhir outlineMat={outlineMat} />

      {/* Monumental Irregular Mossy Breton Dolmen with Twisted Oak Roots */}
      <SpectralBreachDolmen outlineMat={outlineMat} />

      {/* Grim Ruined 14th-Century Breton Chapel on the North-East Islet */}
      <RuinedChapel outlineMat={outlineMat} />

      {/* Distant 14th-Century Breton Coastal Keep & Village Silhouette */}
      <DistantCoastalKeep />

      {/* Twin Jagged Reef-Gate Pillars & Medieval Beacon Braziers (Open Sea Gate) */}
      <OpenSeaGate outlineMat={outlineMat} />

      {/* Heavy Slanted Finistère Storm Rain Squall + Subtle Shore/Water Ripples */}
      <BretonStormRain />

      {/* Multi-Layered Low-Hanging Coastal Sea-Mist */}
      {mistConfigs.map((cfg, idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            mistRefs.current[idx] = el;
          }}
          position={cfg.pos}
          rotation={[0, cfg.rotY, 0]}
          scale={cfg.scale}
          material={mistMaterials[idx]}
          renderOrder={4}
        >
          <planeGeometry args={[1, 1]} />
        </mesh>
      ))}
    </group>
  );
};

export default CrozonCove;
