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
  smoothNoise,
  type PierBox,
  type SeaStackDef,
} from '../config/crozonWorld';
import { runtimeState, useGameStore } from '../state/gameStore';
import {
  createBdToonMaterial,
  createBretonSeaShaderMaterial,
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
  // Also include the wet stone approach ramp from Chapel Pier up to Yann & Chapel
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
      // Strong gale bend along local Z + organic droop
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
    // Slight common storm-wind lean so turf feels wind-beaten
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
 * Low gnarled wind-hugging dark-green coastal gorse bramble (ZERO cartoon cones!)
 * Built from flat tangled thorny branches & sparse muted dusty-ochre buds (#8f753a).
 */
function buildGorseBrambleGeometry(): THREE.BufferGeometry {
  const rng = createRng(419);
  const parts: THREE.BufferGeometry[] = [];
  const woodCol = new THREE.Color('#39402e');
  const darkLeafCol = new THREE.Color('#475438');
  const mutedBudCol = new THREE.Color('#8f753a');
  const tmp = new THREE.Color();

  // 16 low sprawling tangled bramble sprigs hugging the cliff moor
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
      // Jagged irregular bramble profile tapering toward outer tip
      const widthMod = 0.55 + Math.sin(hNorm * Math.PI) * 0.75 * (1 - hNorm * 0.45);
      pos.setX(v, pos.getX(v) * widthMod);
      // Low crouched wind-flattened arch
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
 * Sparse wind-beaten dusty dark-mauve Breton wild heather sprigs (#745869) hugging the bleak moor.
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
    // Sharp fractured slate/granite ledge planes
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
 * Weathered chiseled stone runes CanvasTexture for the Menhir & Spectral Dolmen:
 * deep shadowed granite incisions glowing with pale, ancient spectral sea-cyan (#4fc2b8).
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
    // Deep carved granite recess shadow
    ctx.save();
    ctx.translate(-3, -3);
    ctx.strokeStyle = 'rgba(8, 13, 16, 0.88)';
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawFn();
    ctx.restore();

    // Restrained ancient spectral sea-cyan outer glow
    ctx.save();
    ctx.strokeStyle = 'rgba(79, 194, 184, 0.34)';
    ctx.lineWidth = 13;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawFn();
    ctx.restore();

    // Pale carved mineral-cyan runic core
    ctx.save();
    ctx.strokeStyle = '#7de0d6';
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawFn();
    ctx.restore();
  };

  // Ancient Breton Triskell in upper half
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

  // Ancient vertical Celtic/Breton runes in lower half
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
 * Faceted dark wet Breton granite sea-stack geometry with storm-lashed base & damp moss crown.
 */
function buildSeaStackGeometry(stack: SeaStackDef): THREE.BufferGeometry {
  const radialSegs = 10;
  const heightSegs = 7;
  const totalHeight = stack.height + 4.2;
  const geom = new THREE.CylinderGeometry(
    stack.radius * 0.24,
    stack.radius * 1.18,
    totalHeight,
    radialSegs,
    heightSegs,
    false
  );
  geom.translate(0, totalHeight * 0.5 - 4.2, 0);

  const pos = geom.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cWet = new THREE.Color('#313c40');
  const cGranite = new THREE.Color('#576267');
  const cLightRock = new THREE.Color('#707877');
  const cMoss = new THREE.Color('#57644b');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const angle = Math.atan2(vz, vx);
    const hNorm = Math.max(0, Math.min(1, (vy + 4.2) / totalHeight));

    const ridge =
      Math.sin(angle * 3 + stack.seed * 4.1 + hNorm * 2.6) * 0.21 +
      Math.cos(angle * 5 - stack.seed * 2.7 - hNorm * 3.8) * 0.12;
    const stepLedge = Math.sin(hNorm * Math.PI * 3.5 + stack.seed) * 0.09;
    const scale = 1 + ridge + stepLedge;

    const nx = vx * scale + Math.sin(stack.seed * 3.1) * hNorm * stack.radius * 0.18;
    const nz = vz * scale + Math.cos(stack.seed * 2.3) * hNorm * stack.radius * 0.16;
    const ny = vy + (hNorm > 0.9 ? Math.sin(angle * 2 + stack.seed) * 0.65 : 0);

    pos.setXYZ(i, nx, ny, nz);

    if (ny < 0.95) {
      tmp.copy(cWet);
    } else if (hNorm > 0.82) {
      tmp.copy(cGranite).lerp(cMoss, (hNorm - 0.82) / 0.18);
    } else {
      tmp.copy(cGranite).lerp(cLightRock, Math.max(0, ridge * 2.1 + 0.15));
    }
    colors[i * 3 + 0] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const faceted = geom.toNonIndexed();
  geom.dispose();
  faceted.computeVertexNormals();
  return faceted;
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
 * Distant 14th-Century Breton Coastal Keep & Village Silhouette on the far headland (48, -36),
 * softly veiled in storm mist — echoing the iconic cliff-castle vista of Gemini_Generated_Gif.gif & cliff-menhir.jpeg.
 */
const DistantCoastalKeep: React.FC = () => {
  const pennantRef = useRef<THREE.Mesh>(null);

  const mats = useMemo(
    () => ({
      rock: createBdToonMaterial('#2a3236', { textureKind: 'granite', textureRepeat: 2 }),
      stone: createBdToonMaterial('#474f52', { textureKind: 'masonry', textureRepeat: [3, 2] }),
      darkStone: createBdToonMaterial('#353c40', { textureKind: 'masonry', textureRepeat: 2 }),
      roof: createBdToonMaterial('#283137'),
      banner: createBdToonMaterial('#5c2c27'),
      emberWindow: createBdToonMaterial('#e89635', {
        emissive: '#e89635',
        emissiveIntensity: 2.2,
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
      {/* Craggy sea-cliff headland base rising out of the storm Atlantic */}
      <mesh position={[0, 3.2, 0]} material={mats.rock}>
        <cylinderGeometry args={[10.5, 16.5, 10.5, 9, 2]} />
      </mesh>
      <mesh position={[12.5, 1.5, 4.0]} material={mats.rock}>
        <cylinderGeometry args={[7.5, 12.0, 7.5, 8, 1]} />
      </mesh>

      {/* Main 14th-century square stone Keep (Donjon) */}
      <group position={[0, 8.2, 0]}>
        <mesh position={[0, 5.2, 0]} material={mats.stone}>
          <boxGeometry args={[6.4, 10.4, 6.4]} />
        </mesh>
        {/* Crenellated parapet battlements */}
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
        {/* Flagpole & storm-whipped tattered Breton pennant */}
        <mesh position={[0, 13.0, 0]} material={mats.darkStone}>
          <cylinderGeometry args={[0.08, 0.1, 3.8, 5]} />
        </mesh>
        <mesh ref={pennantRef} position={[1.1, 14.3, 0]} material={mats.banner}>
          <boxGeometry args={[2.1, 0.62, 0.08]} />
        </mesh>
        {/* Tiny warm distant watch-window glow */}
        <mesh position={[0, 7.0, 3.24]} material={mats.emberWindow}>
          <boxGeometry args={[0.55, 1.0, 0.1]} />
        </mesh>

        {/* Flanking curtain walls & 3 round corner watchtowers */}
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

      {/* Clustered medieval Breton harbor village silhouettes below the keep wall */}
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
        9.4 + Math.sin(t * 6.5 + offset) * 0.9 + Math.sin(t * 13.0) * 0.4;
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

      {/* Mooring bollard & damp coiled rope */}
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

      {/* Crooked weathered lantern post & warm amber caged pier lantern */}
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
            intensity={9.4}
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
 * Ancient asymmetric 4.6m Runic Menhir at WORLD_LANDMARKS.menhir:
 * rugged dark wet granite with mossy cracks, chiseled pale spectral sea-cyan Triskell/runes
 * (#4fc2b8 — ancient & brooding, not bright neon), mossy collar stones & subtle drifting motes.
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
      // Rugged asymmetric 4.6m standing stone matching cliff-menhir.jpeg & Gemini_Generated_Gif.gif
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
        // Asymmetric ancient monolithic profile with slight natural lean & shoulder ledges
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
        mossStoneMat: createBdToonMaterial('#3f4a3f', {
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

    // Restrained ancient spectral sea-cyan glow (brooding, never glaring neon)
    const idlePulse = 0.72 + Math.sin(t * 1.8) * 0.18;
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
        : 2.2 + Math.sin(t * 1.8) * 0.5;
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
      {/* Main asymmetric ancient granite standing stone */}
      <mesh geometry={menhirGeom} material={stoneMat} castShadow receiveShadow />
      <mesh geometry={menhirGeom} material={outlineMat} scale={[1.018, 1.008, 1.018]} />

      {/* Mossy plinth collar */}
      <mesh geometry={plinthGeom} material={mossStoneMat} castShadow receiveShadow />

      {/* Deeply chiseled pale spectral sea-cyan Triskell & Runes */}
      <mesh position={[0.04, 2.38, 0.78]} rotation={[-0.12, 0, 0]}>
        <planeGeometry args={[1.2, 2.46]} />
        <meshStandardMaterial
          ref={runeMatRef}
          {...(runeTexture ? { map: runeTexture, emissiveMap: runeTexture } : {})}
          color="#6ad4ca"
          emissive="#4fc2b8"
          emissiveIntensity={0.78}
          transparent
          alphaTest={0.08}
          depthWrite={false}
          roughness={0.45}
        />
      </mesh>

      {/* Mossy granite offering boulders around base */}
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

      {/* Subtle floating pale spectral cyan motes */}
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

      {/* Pale spectral cyan point light */}
      <pointLight
        ref={pointLightRef}
        position={[0, 2.5, 1.5]}
        color="#4fc2b8"
        intensity={2.2}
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
 * Massive Grim Mossy 3-Stone Breton Dolmen at WORLD_LANDMARKS.spectralBreach ({ x: -15.5, y: 2.25, z: 14.2 }):
 * Directly modeled after dolmen-combat.jpeg — two colossal rough-hewn mossy granite megalith uprights
 * supporting a thick tilted mossy granite capstone slab, subtle etched ancient cyan runes on the stones,
 * and low curling ghostly grave mist pooling beneath the stone threshold (ZERO bright neon boxes!).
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
    stoneMat,
    darkStoneMat,
    runeTexture,
    graveMistMats,
    wispMat,
    wisps,
  } = useMemo(() => {
    const sculptMegalith = (
      w: number,
      h: number,
      d: number,
      seed: number,
      mossTopStart: number
    ) => {
      const g = new THREE.BoxGeometry(w, h, d, 4, 4, 4);
      const pos = g.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      const cDark = new THREE.Color('#444e52');
      const cMid = new THREE.Color('#5d6666');
      const cLit = new THREE.Color('#757d78');
      const cMoss = new THREE.Color('#566647');
      const tmp = new THREE.Color();

      for (let i = 0; i < pos.count; i++) {
        let vx = pos.getX(i);
        let vy = pos.getY(i);
        let vz = pos.getZ(i);
        const hNorm = (vy + h * 0.5) / h;

        // Rough-hewn ancient megalith tapering & organic granite cleavage
        const taper = 1.0 - hNorm * 0.16;
        const n1 = Math.sin(vx * 2.1 + vy * 1.7 + seed) * 0.14;
        const n2 = Math.cos(vz * 2.3 - vy * 1.5 + seed * 1.7) * 0.12;
        vx = vx * taper + n1;
        vz = vz * taper + n2;
        vy += Math.sin(vx * 1.8 + vz * 1.6 + seed) * 0.08;
        pos.setXYZ(i, vx, vy, vz);

        if (hNorm > mossTopStart) {
          tmp.copy(cLit).lerp(cMoss, Math.min(1, (hNorm - mossTopStart) / (1 - mossTopStart)));
        } else if (hNorm > 0.25) {
          tmp.copy(cMid).lerp(cLit, (hNorm - 0.25) / 0.55);
        } else {
          tmp.copy(cDark).lerp(cMid, hNorm / 0.25);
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

    const leftP = sculptMegalith(1.22, 2.35, 1.35, 1.4, 0.72);
    const rightP = sculptMegalith(1.32, 2.55, 1.42, 3.8, 0.70);
    const cap = sculptMegalith(3.95, 1.15, 2.15, 7.2, 0.56);

    // 3 overlapping low curling spectral grave-mist layers beneath the Dolmen arch
    const gMistMats = [
      createMistShaderMaterial(2.1, 0.34, '#60a8a2'),
      createMistShaderMaterial(5.4, 0.28, '#558788'),
      createMistShaderMaterial(8.7, 0.24, '#739a9a'),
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
      stoneMat: createBdToonMaterial('#ffffff', {
        vertexColors: true,
        textureKind: 'granite',
        textureRepeat: 2,
        rimColor: '#699994',
        rimStrength: 0.16,
      }),
      darkStoneMat: createBdToonMaterial('#343c3f', {
        textureKind: 'granite',
        textureRepeat: 2,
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
      stoneMat.dispose();
      darkStoneMat.dispose();
      runeTexture?.dispose();
      graveMistMats.forEach((m) => m.dispose());
      wispMat.dispose();
    };
  }, [
    leftPillarGeom,
    rightPillarGeom,
    capstoneGeom,
    stoneMat,
    darkStoneMat,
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
      breachLightRef.current.intensity = 3.2 + Math.sin(t * 2.1) * 0.65;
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
      {/* Mossy broken threshold flagstones beneath the dolmen arch */}
      {[
        [0, 0.05, 0.2, 2.2, 1.6, 0.1],
        [-0.85, 0.04, 1.35, 1.15, 0.95, -0.25],
        [0.9, 0.04, 1.2, 1.25, 0.85, 0.35],
      ].map(([fx, fy, fz, fw, fd, ry], i) => (
        <mesh key={i} position={[fx, fy, fz]} rotation={[0, ry, 0]} material={darkStoneMat} receiveShadow>
          <boxGeometry args={[fw, 0.14, fd]} />
        </mesh>
      ))}

      {/* Left colossal rough-hewn upright megalith */}
      <group position={[-1.25, 1.02, -0.1]} rotation={[0.04, 0.14, -0.09]}>
        <mesh geometry={leftPillarGeom} material={stoneMat} castShadow receiveShadow />
        <mesh geometry={leftPillarGeom} material={outlineMat} scale={[1.018, 1.01, 1.018]} />
      </group>

      {/* Right colossal rough-hewn upright megalith + subtle etched ancient runes */}
      <group position={[1.28, 1.12, 0.06]} rotation={[-0.03, -0.18, 0.08]}>
        <mesh geometry={rightPillarGeom} material={stoneMat} castShadow receiveShadow />
        <mesh geometry={rightPillarGeom} material={outlineMat} scale={[1.018, 1.01, 1.018]} />
        {/* Subtle carved pale cyan rune inscription on the right dolmen stone face */}
        <mesh position={[0, 0.05, 0.72]} rotation={[0, 0.08, 0]}>
          <planeGeometry args={[0.78, 1.56]} />
          <meshStandardMaterial
            {...(runeTexture ? { map: runeTexture, emissiveMap: runeTexture } : {})}
            color="#58b9b0"
            emissive="#4fc2b8"
            emissiveIntensity={0.62}
            transparent
            alphaTest={0.08}
            depthWrite={false}
            roughness={0.5}
          />
        </mesh>
      </group>

      {/* Colossal tilted mossy granite capstone slab bridging across the uprights (like dolmen-combat.jpeg!) */}
      <group position={[0.04, 2.52, -0.02]} rotation={[0.06, -0.04, 0.12]}>
        <mesh geometry={capstoneGeom} material={stoneMat} castShadow receiveShadow />
        <mesh geometry={capstoneGeom} material={outlineMat} scale={[1.012, 1.022, 1.016]} />
      </group>

      {/* Flanking ancient mossy fallen offering boulders */}
      {[
        [-2.35, 0.34, 0.65, 0.65, 0.58],
        [2.45, 0.38, 0.48, 0.72, 0.62],
        [-1.85, 0.28, -1.25, 0.58, 0.52],
        [1.95, 0.32, -1.18, 0.64, 0.56],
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

      {/* Low curling ghostly grave mist pooling under the dolmen arch (subtle & eerie) */}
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

      {/* Subtle ghostly pale-cyan grave embers drifting slowly from beneath the dolmen */}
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

      {/* Restrained eerie pale spectral sea-cyan glow emanating from the dark dolmen hollow */}
      <pointLight
        ref={breachLightRef}
        position={[0, 1.15, 0.2]}
        color="#4fc2b8"
        intensity={3.2}
        distance={12}
        decay={1.9}
      />
    </group>
  );
};

/**
 * Grim Ruined 14th-Century Breton Chapel at WORLD_LANDMARKS.chapelCenter (matching cove-boat.jpeg):
 * dark weathered coursed Breton granite masonry, broken wet slate roof, forged iron cross,
 * warm flickering amber candlelit doorway & lancet windows cutting through the storm fog,
 * and carved dark stone stairs ascending the rocky sea-stack.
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
      stone: createBdToonMaterial('#747b78', {
        textureKind: 'masonry',
        textureRepeat: [3, 2],
        rimColor: '#909b9c',
        rimStrength: 0.14,
      }),
      darkStone: createBdToonMaterial('#51585a', {
        textureKind: 'masonry',
        textureRepeat: [2, 2],
      }),
      mossFlagstone: createBdToonMaterial('#4b5349', {
        textureKind: 'granite',
        textureRepeat: [3, 3],
      }),
      slateRoof: createBdToonMaterial('#313b41', {
        textureKind: 'granite',
        textureRepeat: [4, 2],
        rimColor: '#7b8a90',
        rimStrength: 0.16,
      }),
      timber: createBdToonMaterial('#47382b', {
        textureKind: 'wood',
        textureRepeat: [2, 1],
      }),
      iron: createBdToonMaterial('#1c2124', {
        rimColor: '#6f7e85',
        rimStrength: 0.14,
      }),
      bronze: createBdToonMaterial('#594e33'),
      doorGlow: createBdToonMaterial('#f5b456', {
        emissive: '#e89635',
        emissiveIntensity: 2.2,
      }),
      windowGlow: createBdToonMaterial('#e5a347', {
        emissive: '#e89635',
        emissiveIntensity: 1.45,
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
      windowMatRef.current.emissiveIntensity = 1.4 + Math.sin(t * 5.6 + 1.1) * 0.22;
    }
  });

  return (
    <group>
      <group
        position={[WORLD_LANDMARKS.chapelCenter.x, chapelY - 0.14, WORLD_LANDMARKS.chapelCenter.z]}
        rotation={[0, facingYaw, 0]}
      >
        {/* Damp mossy flagstone sanctuary terrace */}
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

        {/* Stone foundation plinth */}
        <mesh position={[0, -0.35, 0]} material={mats.darkStone} receiveShadow>
          <boxGeometry args={[5.2, 1.1, 7.3]} />
        </mesh>

        {/* Main weathered coursed-masonry stone nave walls */}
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

        {/* Front & back stone gables */}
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

        {/* Stepped Breton side buttresses */}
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

        {/* Narrow Gothic lancet windows glowing warm amber candlelight */}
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

        {/* Broken wet slate pitched roof revealing ruined oak rafters */}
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

        {/* Breton Bell-Gable (Clocher-Mur) with forged iron cross & tarnished bronze bell */}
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
          {/* Forged dark wrought-iron cross crowning the bell-gable */}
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

        {/* Rear ridge wrought-iron cross */}
        <group position={[0, 6.12, -3.12]}>
          <mesh material={mats.iron}>
            <boxGeometry args={[0.1, 0.82, 0.1]} />
          </mesh>
          <mesh position={[0, 0.15, 0]} material={mats.iron}>
            <boxGeometry args={[0.52, 0.09, 0.09]} />
          </mesh>
        </group>

        {/* Front entrance porch with warm flickering amber candlelit doorway cutting through the storm fog */}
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

      {/* Carved dark granite stairs ascending the rocky sea-stack */}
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
 * Open Sea Gate (Passe du Large) at WORLD_LANDMARKS.openSeaGate.
 */
const OpenSeaGate: React.FC<{
  outlineMat: THREE.MeshBasicMaterial;
}> = ({ outlineMat }) => {
  const openSeaUnlocked = useGameStore((s) => s.openSeaUnlocked);

  const barrierRef = useRef<THREE.Mesh>(null);
  const sigilGroupRef = useRef<THREE.Group>(null);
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

  const { barrierMat, woodMat, ironMat, goldLanternMat } = useMemo(() => {
    const bMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColorA: { value: new THREE.Color('#4fc2b8') },
        uColorB: { value: new THREE.Color('#495c61') },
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
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        varying vec2 vUv;

        void main() {
          float edgeX = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
          float edgeY = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
          float w1 = sin(vUv.x * 18.0 + uTime * 1.4 + sin(vUv.y * 6.0 - uTime)) * 0.5 + 0.5;
          float w2 = cos(vUv.x * 9.0 - uTime * 1.9 + vUv.y * 10.0) * 0.5 + 0.5;
          float ribbons = smoothstep(0.32, 0.82, w1 * 0.6 + w2 * 0.4);
          vec3 col = mix(uColorB, uColorA, ribbons);
          float alpha = edgeX * edgeY * (0.24 + ribbons * 0.30);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    return {
      barrierMat: bMat,
      woodMat: createBdToonMaterial('#4f3f30', { textureKind: 'wood', textureRepeat: 1 }),
      ironMat: createBdToonMaterial('#21272b'),
      goldLanternMat: createBdToonMaterial('#f5b456', {
        emissive: '#e89635',
        emissiveIntensity: 2.3,
      }),
    };
  }, []);

  useEffect(() => {
    return () => {
      barrierMat.dispose();
      woodMat.dispose();
      ironMat.dispose();
      goldLanternMat.dispose();
    };
  }, [barrierMat, woodMat, ironMat, goldLanternMat]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (!openSeaUnlocked) {
      barrierMat.uniforms.uTime.value = t;
      if (sigilGroupRef.current) {
        sigilGroupRef.current.position.y = 3.2 + Math.sin(t * 1.7) * 0.35;
      }
    } else {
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

  return (
    <group>
      {!openSeaUnlocked ? (
        <group position={[WORLD_LANDMARKS.openSeaGate.x, 0, -38.4]}>
          <mesh ref={barrierRef} position={[0, 4.4, 0]} material={barrierMat}>
            <planeGeometry args={[17.5, 9.2, 12, 6]} />
          </mesh>
          <group ref={sigilGroupRef} position={[0, 3.2, 0.2]}>
            {[-4.2, 0, 4.2].map((sx, idx) => (
              <mesh key={idx} position={[sx, idx === 1 ? 0.6 : 0, 0]}>
                <ringGeometry args={[0.85, 1.0, 18]} />
                <meshBasicMaterial
                  color="#58cfc5"
                  transparent
                  opacity={0.48}
                  side={THREE.DoubleSide}
                  depthWrite={false}
                />
              </mesh>
            ))}
          </group>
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
              <mesh position={[0, 2.25, 0]}>
                <sphereGeometry args={[0.68, 10, 10]} />
                <meshBasicMaterial
                  color="#e89635"
                  transparent
                  opacity={0.22}
                  depthWrite={false}
                  blending={THREE.AdditiveBlending}
                />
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
 * Heavy slanted wind-driven Finistère rain squall (720 streaks) + animated ground/water splash ripples
 * (zero per-frame allocations).
 */
const BretonStormRain: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const linesRef = useRef<THREE.LineSegments>(null);
  const splashRefs = useRef<Array<THREE.Mesh | null>>([]);

  const DROP_COUNT = 720;
  const SPLASH_COUNT = 24;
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
      opacity: 0.34,
      depthWrite: false,
    });

    const splashes = Array.from({ length: SPLASH_COUNT }, (_, idx) => ({
      ox: (rng() - 0.5) * 20,
      oz: (rng() - 0.5) * 20,
      phase: (idx / SPLASH_COUNT) + rng() * 0.25,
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

    // Subtle thin slate-mist raindrop ripples over water & low wet shore puddles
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
 * Full "Crique de Crozon" V3 Bleak 14th-Century Medieval Finistère 3D Environment.
 */
export const CrozonCove: React.FC = () => {
  const skyDomeRef = useRef<THREE.Mesh>(null);
  const seaMatRef = useRef<THREE.ShaderMaterial>(null);
  const stormLightRef = useRef<THREE.DirectionalLight>(null);
  const horizonFlashLightRef = useRef<THREE.DirectionalLight>(null);
  const lightningValRef = useRef<number>(0);

  const foamRingRefs = useRef<Array<THREE.Mesh | null>>([]);
  const mistRefs = useRef<Array<THREE.Mesh | null>>([]);
  const windTimeUniformRef = useRef<{ value: number }>({ value: 0 });

  // Instanced low windswept dark coastal flora, jagged boulders & flat trail flagstones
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

    // Heavy brooding Finistère storm sky dome
    const paintedSkyTex = createPaintedSkyTexture();
    const sMat = new THREE.MeshBasicMaterial({
      map: paintedSkyTex,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    // 1. Terrain mesh: 110x110, 128x128 subdivisions displaced via exact getTerrainHeight
    const tGeom = new THREE.PlaneGeometry(110, 110, 128, 128);
    tGeom.rotateX(-Math.PI / 2);
    const tPos = tGeom.attributes.position;
    for (let i = 0; i < tPos.count; i++) {
      const vx = tPos.getX(i);
      const vz = tPos.getZ(i);
      tPos.setY(i, getTerrainHeight(vx, vz));
    }
    tGeom.computeVertexNormals();

    // Heavily desaturated damp 14th-century Finistère moor, muddy cliff trail & wet granite cliffs
    const tNorm = tGeom.attributes.normal;
    const tColors = new Float32Array(tPos.count * 3);

    const colDeepBed = new THREE.Color('#293439');
    const colWetRocks = new THREE.Color('#3b4448');
    const colWetPebbles = new THREE.Color('#5c6057');
    const colBleakHeath = new THREE.Color('#4f5a41');
    const colDarkMoss = new THREE.Color('#404c35');
    const colDustyHeatherSoil = new THREE.Color('#5e4e57');
    const colDustyGorseSoil = new THREE.Color('#665d3f');
    const colMuddyTrail = new THREE.Color('#635445');
    const colWetCliff = new THREE.Color('#566166');
    const colCliffLichen = new THREE.Color('#6d7767');
    const tmpCol = new THREE.Color();

    for (let i = 0; i < tPos.count; i++) {
      const vx = tPos.getX(i);
      const vy = tPos.getY(i);
      const vz = tPos.getZ(i);
      const ny = tNorm.getY(i);

      if (vy < 0.7) {
        const wetT = Math.max(0, Math.min(1, (vy + 1.8) / 2.5));
        tmpCol.copy(colDeepBed).lerp(colWetRocks, wetT);
      } else if (vy < 2.15) {
        const beachT = (vy - 0.7) / 1.45;
        tmpCol.copy(colWetRocks).lerp(colWetPebbles, Math.min(1, beachT * 1.4));
      } else if (vy < 6.8) {
        const mVar = smoothNoise(vx * 0.12 - 2.3, vz * 0.12 + 5.1);
        tmpCol.copy(colBleakHeath).lerp(colDarkMoss, mVar * 0.55);

        const hPatch = smoothNoise(vx * 0.14 + 4.2, vz * 0.14 - 2.1);
        const gPatch = smoothNoise(vx * 0.16 - 8.5, vz * 0.16 + 6.3);
        if (hPatch > 0.65) {
          tmpCol.lerp(colDustyHeatherSoil, Math.min(0.65, (hPatch - 0.65) * 2.4));
        } else if (gPatch > 0.68) {
          tmpCol.lerp(colDustyGorseSoil, Math.min(0.55, (gPatch - 0.68) * 2.1));
        }

        // Steep cliff faces reveal striated wet dark granite + grey-green coastal lichen
        if (ny < 0.76) {
          const rockT = Math.min(1, (0.76 - ny) * 3.2);
          const lichen = smoothNoise(vx * 0.28, vy * 0.42 + vz * 0.28);
          tmpCol.lerp(lichen > 0.62 ? colCliffLichen : colWetCliff, rockT);
        }
      } else {
        const lichen = smoothNoise(vx * 0.24, vy * 0.36 + vz * 0.24);
        tmpCol.copy(colWetCliff).lerp(colCliffLichen, lichen * 0.45);
        if (ny > 0.76) {
          tmpCol.lerp(colBleakHeath, Math.min(0.75, (ny - 0.76) * 3.4));
        }
      }

      // Muddy cliffside dirt trail winding from beach past Spectral Dolmen to Menhir bluff
      if (vy > 1.2 && ny > 0.62) {
        const trailDist = getDistanceToCliffTrail(vx, vz);
        if (trailDist < 2.2) {
          const trailBlend = Math.max(0, 1 - trailDist / 2.2);
          const noiseBreak = 0.72 + smoothNoise(vx * 0.55, vz * 0.55) * 0.28;
          tmpCol.lerp(colMuddyTrail, trailBlend * trailBlend * 0.85 * noiseBreak);
        }
      }

      tColors[i * 3 + 0] = tmpCol.r;
      tColors[i * 3 + 1] = tmpCol.g;
      tColors[i * 3 + 2] = tmpCol.b;
    }
    tGeom.setAttribute('color', new THREE.BufferAttribute(tColors, 3));

    const tMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'terrain',
      textureRepeat: 26,
      bumpScale: 0.055,
    });

    // 2. Dark wet storm-lashed granite sea stacks + surf collar rings
    const stackMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'granite',
      textureRepeat: [2, 3],
      rimColor: '#6f8187',
      rimStrength: 0.16,
    });
    const foamMat = new THREE.MeshBasicMaterial({
      color: '#cfd8d5',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const stacks = SEA_STACKS.map((stack) => ({
      stack,
      geom: buildSeaStackGeometry(stack),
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
        4.2 + extraPad
      )
        return true;
      if (Math.hypot(x - WORLD_LANDMARKS.chapelCenter.x, z - WORLD_LANDMARKS.chapelCenter.z) < 6.8 + extraPad)
        return true;
      if (Math.hypot(x - WORLD_LANDMARKS.yannPos.x, z - WORLD_LANDMARKS.yannPos.z) < 3.5 + extraPad)
        return true;
      if (Math.hypot(x - 18.4, z - -14.8) < 3.1 + extraPad) return true;
      // Keep the muddy dirt trail clear of boulders/brambles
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

    // Scatter low wind-bent grass, gnarled dark gorse brambles & sparse wild heather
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

    // Scatter jagged broken granite ledges & wet coastal boulders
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

    // Place flat weathered trail flagstones along the muddy cliffside path (echoing Gemini_Generated_Gif.gif!)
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
        // Compute local ground slope tilt so flagstones sit flush on the muddy path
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

    // GPU storm-wind swaying material for wind-bent coastal grass, gorse & heather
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

    // 4. Rich multi-layered low-hanging sea-mist rolling around cliff bases & sea stacks
    const mConfigs = [
      { pos: [-8, 1.2, 8] as [number, number, number], scale: [19, 6.2, 1] as [number, number, number], rotY: 0.25, speed: 0.38, seed: 1.1, op: 0.28 },
      { pos: [6, 1.4, -4] as [number, number, number], scale: [24, 7.4, 1] as [number, number, number], rotY: -0.35, speed: 0.32, seed: 2.4, op: 0.25 },
      { pos: [-15, 2.0, -12] as [number, number, number], scale: [22, 8.2, 1] as [number, number, number], rotY: 0.42, speed: 0.26, seed: 3.7, op: 0.32 },
      { pos: [16, 2.4, -10] as [number, number, number], scale: [19, 6.8, 1] as [number, number, number], rotY: -0.55, speed: 0.34, seed: 4.5, op: 0.26 },
      { pos: [-21, 5.8, 13] as [number, number, number], scale: [22, 7.2, 1] as [number, number, number], rotY: 0.65, speed: 0.24, seed: 5.2, op: 0.24 },
      { pos: [24, 5.4, -24] as [number, number, number], scale: [25, 8.5, 1] as [number, number, number], rotY: -0.75, speed: 0.22, seed: 6.1, op: 0.26 },
      { pos: [-3, 1.9, -26] as [number, number, number], scale: [28, 9.2, 1] as [number, number, number], rotY: 0.12, speed: 0.40, seed: 7.3, op: 0.30 },
      { pos: [26, 2.2, 8] as [number, number, number], scale: [24, 8.0, 1] as [number, number, number], rotY: -0.45, speed: 0.30, seed: 8.6, op: 0.28 },
      { pos: [-28, 7.2, -8] as [number, number, number], scale: [28, 9.5, 1] as [number, number, number], rotY: 0.85, speed: 0.24, seed: 9.2, op: 0.28 },
      { pos: [0, 3.0, -38] as [number, number, number], scale: [30, 10.0, 1] as [number, number, number], rotY: 0.05, speed: 0.32, seed: 10.4, op: 0.30 },
      { pos: [-12, 1.1, -6] as [number, number, number], scale: [18, 5.5, 1] as [number, number, number], rotY: 0.52, speed: 0.36, seed: 11.7, op: 0.26 },
      { pos: [14, 1.3, 4] as [number, number, number], scale: [20, 6.0, 1] as [number, number, number], rotY: -0.28, speed: 0.34, seed: 12.9, op: 0.24 },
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
      woodMat: createBdToonMaterial('#564739', { textureKind: 'wood', textureRepeat: [1, 2] }),
      darkWoodMat: createBdToonMaterial('#3d3228', { textureKind: 'wood', textureRepeat: [2, 1] }),
      ropeMat: createBdToonMaterial('#7d6f54', { textureKind: 'hatch', textureRepeat: 2 }),
      ironMat: createBdToonMaterial('#21272b', { rimColor: '#6d7c82', rimStrength: 0.14 }),
      pierLanternGlowMat: createBdToonMaterial('#f5b456', {
        emissive: '#e89635',
        emissiveIntensity: 2.3,
      }),
      heatherMat: makeWindSwayMat(0.08, 'bd-heather-wind-v3'),
      gorseMat: makeWindSwayMat(0.055, 'bd-gorse-wind-v3'),
      grassMat: makeWindSwayMat(0.18, 'bd-coastal-grass-wind-v3'),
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

  // Populate instanced matrices once on mount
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

  // Dispose GPU geometries & materials cleanly on unmount
  useEffect(() => {
    return () => {
      skyMat.dispose();
      seaMat.dispose();
      terrainGeom.dispose();
      terrainMat.dispose();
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

  // Animate storm sea, sky drift, periodic faint sheet-lightning, wind sway, surf rings & coastal mist
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    windTimeUniformRef.current.value = t;

    // Periodic faint distant sheet-lightning double-pulse behind the storm clouds every ~17s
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

    for (let i = 0; i < seaStackItems.length; i++) {
      const ring = foamRingRefs.current[i];
      if (!ring) continue;
      const st = seaStackItems[i].stack;
      const swell = getWaveHeight(st.x, st.z, t);
      ring.position.y = 0.08 + swell * 0.45;
      const pulse = 1.0 + Math.sin(t * 2.5 + st.seed * 2.0) * 0.07;
      ring.scale.set(pulse, 1, pulse);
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

      {/* Bleak Damp Finistère Terrain with Muddy Dirt Trail & Pen-Hatch Splat */}
      <mesh geometry={terrainGeom} material={terrainMat} receiveShadow />

      {/* Violent Stormy Atlantic Ocean */}
      <mesh position={[0, WATER_LEVEL, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[190, 190, 144, 144]} />
        <primitive object={seaMat} ref={seaMatRef} attach="material" />
      </mesh>

      {/* Storm-Lashed Dark Wet Granite Sea Stacks + Crashing Surf Collar Rings */}
      {seaStackItems.map(({ stack, geom, foamGeom, mat, foamMat }, idx) => (
        <group key={idx} position={[stack.x, 0, stack.z]}>
          <mesh geometry={geom} material={mat} castShadow receiveShadow />
          <mesh geometry={geom} material={outlineMat} scale={[1.016, 1.008, 1.016]} />
          <mesh
            ref={(el) => {
              foamRingRefs.current[idx] = el;
            }}
            position={[0, 0.08, 0]}
            geometry={foamGeom}
            material={foamMat}
          />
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

      {/* Grim Mossy 3-Stone Breton Spectral Breach Dolmen */}
      <SpectralBreachDolmen outlineMat={outlineMat} />

      {/* Grim Ruined 14th-Century Breton Chapel on the North-East Islet */}
      <RuinedChapel outlineMat={outlineMat} />

      {/* Distant 14th-Century Breton Coastal Keep & Village Silhouette */}
      <DistantCoastalKeep />

      {/* Open Sea Gate (Passe du Large) */}
      <OpenSeaGate outlineMat={outlineMat} />

      {/* Heavy Slanted Finistère Storm Rain Squall + Ground/Water Splashes */}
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
