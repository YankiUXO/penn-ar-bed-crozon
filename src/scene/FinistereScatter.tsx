import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  CHUNKS_X,
  CHUNKS_Z,
  CHUNK_SIZE,
  WORLD_MIN_X,
  WORLD_MIN_Z,
} from '../config/crozonWorld';
import { generateChunkScatter } from '../config/chunkScatter';
import { isDemLoaded } from '../config/finistereDem';
import {
  registerChunkColliders,
  unregisterChunkColliders,
} from '../config/worldColliders';
import { createBdToonMaterial } from '../engine/shaders/bdMaterials';
import { runtimeState, useGameStore } from '../state/gameStore';

// Pool capacities tuned for snappy WebGL/SwiftShader rendering across radius 3 tree/tor silhouette ring
// and radius 2 flora tuft ring (sorted nearest-first so close chunks are never starved).
const CAP_OAKS = 420;
const CAP_PINES = 480;
const CAP_GRANITE_TORS = 420;
const CAP_QUARTZ_TORS = 360;
const CAP_RUIN_WALLS = 140;
const CAP_FLORA_TUFTS = 1800;

const VISUAL_RING_RADIUS = 3;
const FLORA_RING_RADIUS = 2;
const COLLIDER_RING_RADIUS = 1;

// Precomputed chunk offsets sorted by squared distance so closest chunks populate pools first
const SORTED_CHUNK_OFFSETS: ReadonlyArray<readonly [number, number, number]> = (() => {
  const list: Array<[number, number, number]> = [];
  for (let dz = -VISUAL_RING_RADIUS; dz <= VISUAL_RING_RADIUS; dz++) {
    for (let dx = -VISUAL_RING_RADIUS; dx <= VISUAL_RING_RADIUS; dx++) {
      list.push([dx, dz, dx * dx + dz * dz]);
    }
  }
  list.sort((a, b) => a[2] - b[2]);
  return list;
})();

// ============================================================================
// GEOMETRY HELPERS (non-indexed safe merge, vertex colors, zero plain spheres)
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

function applyVerticalColor(
  geo: THREE.BufferGeometry,
  bottomHex: string,
  topHex: string,
  minY: number,
  maxY: number,
  jitter = 0.04,
  seed = 1
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position;
  const cBot = new THREE.Color(bottomHex);
  const cTop = new THREE.Color(topHex);
  const cTmp = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);
  const span = Math.max(0.001, maxY - minY);
  const rng = seededRng(seed);

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, (y - minY) / span));
    cTmp.lerpColors(cBot, cTop, t);
    const j = (rng() - 0.5) * 2 * jitter;
    colors[i * 3 + 0] = Math.max(0, Math.min(1, cTmp.r + j));
    colors[i * 3 + 1] = Math.max(0, Math.min(1, cTmp.g + j));
    colors[i * 3 + 2] = Math.max(0, Math.min(1, cTmp.b + j));
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function buildLimbTube(
  points: THREE.Vector3[],
  rBottom: number,
  rTop: number,
  tubularSegs: number,
  radialSegs: number,
  bottomHex: string,
  topHex: string,
  seed: number
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const raw = new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false);
  const pos = raw.attributes.position;
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const center = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const rng = seededRng(seed);

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, center);
    const flare = t < 0.25 ? 1.0 + Math.pow(1 - t / 0.25, 2) * 0.45 : 1.0;
    const baseR = THREE.MathUtils.lerp(rBottom, rTop, Math.pow(t, 0.85)) * flare;
    const _n = frames.normals[i];
    const _b = frames.binormals[i];
    for (let j = 0; j <= radialSegs; j++) {
      const idx = i * (radialSegs + 1) + j;
      offset.set(pos.getX(idx) - center.x, pos.getY(idx) - center.y, pos.getZ(idx) - center.z);
      const bump = 0.88 + rng() * 0.24;
      const rad = baseR * bump;
      // Gently preserve Frenet orientation while tapering
      const dirLen = offset.length();
      if (dirLen > 1e-5) {
        offset.multiplyScalar(rad / dirLen);
      } else {
        offset.copy(_n).addScaledVector(_b, 0.1).normalize().multiplyScalar(rad);
      }
      pos.setXYZ(idx, center.x + offset.x, center.y + offset.y, center.z + offset.z);
    }
  }
  raw.computeVertexNormals();
  const colored = applyVerticalColor(
    raw,
    bottomHex,
    topHex,
    points[0].y,
    points[points.length - 1].y,
    0.035,
    seed + 91
  );
  if (colored !== raw) raw.dispose();
  return colored;
}

/**
 * Hand-sculpted planar-cleaved angular granite / quartzite rock geometry (zero smooth spheres).
 */
function buildCleavedTorGeo(
  rx: number,
  ry: number,
  rz: number,
  planeCount: number,
  seed: number,
  lowHex: string,
  highHex: string,
  lichenHex: string
): THREE.BufferGeometry {
  const rng = seededRng(seed);
  const base = new THREE.IcosahedronGeometry(1.0, 1);
  const geo = base.index ? base.toNonIndexed() : base.clone();
  base.dispose();

  const planes: Array<{ nx: number; ny: number; nz: number; d: number }> = [];
  for (let i = 0; i < planeCount; i++) {
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(2 * rng() - 1);
    const nx = Math.sin(phi) * Math.cos(theta);
    const ny = Math.cos(phi) * 0.88;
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
        x -= pl.nx * push * 0.92;
        y -= pl.ny * push * 0.92;
        z -= pl.nz * push * 0.92;
      }
    }
    if (y < -0.52) y = -0.52 + (y + 0.52) * 0.25;
    pos.setXYZ(i, x * rx, y * ry, z * rz);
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
    const hT = Math.max(0, Math.min(1, (py + ry * 0.5) / (ry * 1.15)));
    cTmp.lerpColors(cLow, cHigh, hT);
    const mossMix = Math.max(0, Math.min(1, (ny - 0.55) * 1.9)) * Math.max(0, Math.min(1, hT * 1.2));
    cTmp.lerp(cLichen, mossMix * 0.55);
    const grit = (rng() - 0.5) * 0.05;
    colors[i * 3 + 0] = Math.max(0, Math.min(1, cTmp.r + grit));
    colors[i * 3 + 1] = Math.max(0, Math.min(1, cTmp.g + grit));
    colors[i * 3 + 2] = Math.max(0, Math.min(1, cTmp.b + grit));
    uv.setXY(i, (px + pz) * 0.45, py * 0.55);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Gnarled windswept Breton oak trunk (rooted skirt, crooked trunk, 3 forked main limbs).
 */
function buildOakTrunkGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(
    buildLimbTube(
      [
        new THREE.Vector3(0, -0.45, 0),
        new THREE.Vector3(0.08, 0.9, 0.04),
        new THREE.Vector3(-0.1, 2.0, 0.14),
        new THREE.Vector3(0.05, 3.05, 0.08),
      ],
      0.46,
      0.21,
      6,
      6,
      '#2d251d',
      '#4f4337',
      101
    )
  );
  // 3 gnarled forked crown boughs
  parts.push(
    buildLimbTube(
      [
        new THREE.Vector3(-0.04, 2.25, 0.08),
        new THREE.Vector3(-0.78, 3.05, 0.36),
        new THREE.Vector3(-1.35, 3.7, 0.42),
      ],
      0.21,
      0.08,
      4,
      5,
      '#392f25',
      '#514539',
      111
    )
  );
  parts.push(
    buildLimbTube(
      [
        new THREE.Vector3(0.04, 2.45, 0.04),
        new THREE.Vector3(0.86, 3.18, -0.32),
        new THREE.Vector3(1.42, 3.85, -0.58),
      ],
      0.19,
      0.08,
      4,
      5,
      '#392f25',
      '#514539',
      121
    )
  );
  parts.push(
    buildLimbTube(
      [
        new THREE.Vector3(0.02, 2.75, 0.06),
        new THREE.Vector3(0.18, 3.65, 0.56),
        new THREE.Vector3(0.32, 4.35, 0.85),
      ],
      0.16,
      0.07,
      4,
      5,
      '#392f25',
      '#514539',
      131
    )
  );
  const merged = mergeGeoms(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Faceted gouache Breton oak foliage pads (5 wind-swept irregular layered bough clusters — zero spheres).
 */
function buildOakCanopyGeo(): THREE.BufferGeometry {
  const clusters: ReadonlyArray<{ x: number; y: number; z: number; rx: number; ry: number; rz: number; ryaw: number; seed: number }> = [
    { x: -1.25, y: 3.85, z: 0.36, rx: 1.48, ry: 0.72, rz: 1.25, ryaw: 0.4, seed: 201 },
    { x: 1.32, y: 3.98, z: -0.45, rx: 1.56, ry: 0.76, rz: 1.32, ryaw: -0.7, seed: 211 },
    { x: 0.25, y: 4.55, z: 0.72, rx: 1.42, ry: 0.78, rz: 1.28, ryaw: 1.1, seed: 221 },
    { x: -0.15, y: 4.92, z: -0.25, rx: 1.72, ry: 0.84, rz: 1.46, ryaw: 2.0, seed: 231 },
    { x: 0.05, y: 3.45, z: -0.68, rx: 1.22, ry: 0.56, rz: 1.02, ryaw: -1.3, seed: 241 },
  ];
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i];
    const pad = buildCleavedTorGeo(
      c.rx,
      c.ry,
      c.rz,
      9,
      c.seed,
      '#243020',
      '#47583a',
      '#586944'
    );
    // Slight angular flatten underside like hand-painted Bourgeon canopy slabs
    const pos = pad.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const py = pos.getY(v);
      if (py < 0) pos.setY(v, py * 0.52);
    }
    pad.rotateY(c.ryaw);
    pad.rotateZ(0.06);
    pad.translate(c.x, c.y, c.z);
    pad.computeVertexNormals();
    parts.push(pad);
  }
  const merged = mergeGeoms(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Slender wind-bent coastal/moorland Breton pine trunk.
 */
function buildPineTrunkGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(
    buildLimbTube(
      [
        new THREE.Vector3(0, -0.45, 0),
        new THREE.Vector3(0.12, 1.4, 0.02),
        new THREE.Vector3(0.32, 3.2, -0.06),
        new THREE.Vector3(0.56, 5.1, -0.1),
      ],
      0.34,
      0.11,
      7,
      6,
      '#32261e',
      '#574334',
      301
    )
  );
  parts.push(
    buildLimbTube(
      [
        new THREE.Vector3(0.28, 3.1, -0.04),
        new THREE.Vector3(-0.42, 3.45, 0.25),
      ],
      0.11,
      0.045,
      3,
      4,
      '#362a21',
      '#4b3b2f',
      311
    )
  );
  parts.push(
    buildLimbTube(
      [
        new THREE.Vector3(0.42, 4.05, -0.08),
        new THREE.Vector3(1.12, 4.3, -0.22),
      ],
      0.10,
      0.04,
      3,
      4,
      '#362a21',
      '#4b3b2f',
      321
    )
  );
  const merged = mergeGeoms(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Asymmetric tiered windswept maritime pine bough fans (notched jagged cones).
 */
function buildPineCanopyGeo(): THREE.BufferGeometry {
  const tiers: ReadonlyArray<{ x: number; y: number; z: number; r: number; h: number; tiltZ: number; rotY: number; seed: number }> = [
    { x: 0.28, y: 3.15, z: 0.04, r: 1.85, h: 1.05, tiltZ: -0.12, rotY: 0.2, seed: 401 },
    { x: 0.42, y: 3.92, z: -0.04, r: 1.56, h: 0.96, tiltZ: -0.10, rotY: 1.05, seed: 411 },
    { x: 0.56, y: 4.68, z: -0.08, r: 1.24, h: 0.88, tiltZ: -0.08, rotY: 1.9, seed: 421 },
    { x: 0.66, y: 5.38, z: -0.12, r: 0.92, h: 0.82, tiltZ: -0.06, rotY: 2.75, seed: 431 },
  ];
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const rng = seededRng(t.seed);
    const coneRaw = new THREE.ConeGeometry(t.r, t.h, 9, 2, false);
    const cone = coneRaw.index ? coneRaw.toNonIndexed() : coneRaw.clone();
    coneRaw.dispose();

    const pos = cone.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      let x = pos.getX(v);
      let y = pos.getY(v);
      let z = pos.getZ(v);
      const rad = Math.hypot(x, z);
      if (rad > 0.08) {
        const ang = Math.atan2(z, x);
        // Jagged Breton pine needle bough notches
        const notch = 0.78 + Math.abs(Math.sin(ang * 4.5 + i)) * 0.34 + (rng() - 0.5) * 0.14;
        x *= notch;
        z *= notch;
        // Subtle wind-swept droop on rim
        y -= (rad / t.r) * 0.16;
      }
      pos.setXYZ(v, x, y, z);
    }
    cone.computeVertexNormals();
    applyVerticalColor(cone, '#1c2a21', '#40563b', -t.h * 0.55, t.h * 0.5, 0.03, t.seed + 19);
    cone.rotateY(t.rotY);
    cone.rotateZ(t.tiltZ);
    cone.translate(t.x, t.y, t.z);
    parts.push(cone);
  }
  const merged = mergeGeoms(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Unit dry-stone ruin wall segment (length = 1 along X, height = 1 from y=0..1, thickness ~ 0.68m along Z),
 * with buried skirt (-0.35m) and irregular weathered boulder crest so sloped terrain never exposes gaps.
 */
function buildRuinWallGeo(): THREE.BufferGeometry {
  const rng = seededRng(505);
  const parts: THREE.BufferGeometry[] = [];
  const stones = 5;
  for (let i = 0; i < stones; i++) {
    const u = (i + 0.5) / stones - 0.5;
    // Ruined stepped silhouette higher near middle, crumbled toward ends
    const edgeDrop = Math.abs(u) > 0.3 ? 0.22 + rng() * 0.2 : rng() * 0.14;
    const h = 1.0 - edgeDrop + 0.35;
    const w = 1.0 / stones + 0.06;
    const d = 0.58 + rng() * 0.18;
    const blockRaw = new THREE.BoxGeometry(w, h, d, 2, 2, 1);
    const block = blockRaw.index ? blockRaw.toNonIndexed() : blockRaw.clone();
    blockRaw.dispose();

    const pos = block.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const px = pos.getX(v);
      const py = pos.getY(v);
      const pz = pos.getZ(v);
      const jitter = (rng() - 0.5) * 0.06;
      pos.setXYZ(v, px + jitter * 0.4, py + jitter * 0.5, pz + jitter);
    }
    block.translate(u, h * 0.5 - 0.35, (rng() - 0.5) * 0.05);
    block.computeVertexNormals();
    applyVerticalColor(block, '#4c5454', '#868d86', -0.35, 1.0, 0.045, 510 + i * 17);
    parts.push(block);
  }
  const merged = mergeGeoms(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Windswept 3-plane botanical tuft geometry made of tapered arched ribbons (heather, gorse, peat sedge).
 * Vertex colors store root-to-tip shading only; per-instance color supplies species tint!
 */
function buildFloraTuftGeo(): THREE.BufferGeometry {
  const rng = seededRng(707);
  const parts: THREE.BufferGeometry[] = [];
  const bladeCount = 9;
  for (let i = 0; i < bladeCount; i++) {
    const angle = (i / bladeCount) * Math.PI * 2 + (rng() - 0.5) * 0.38;
    const tilt = 0.28 + rng() * 0.38;
    const h = 0.62 + rng() * 0.48;
    const w = 0.14 + rng() * 0.09;
    const rad = 0.08 + rng() * 0.2;

    const planeRaw = new THREE.PlaneGeometry(w, h, 1, 2);
    const plane = planeRaw.index ? planeRaw.toNonIndexed() : planeRaw.clone();
    planeRaw.dispose();

    const pos = plane.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) {
      const px = pos.getX(v);
      const py = pos.getY(v) + h * 0.5;
      const t = Math.max(0, Math.min(1, py / h));
      // Taper to jagged tip and bend outward slightly in Atlantic wind
      const taper = 1.0 - t * 0.82;
      const bend = t * t * 0.22;
      pos.setXYZ(v, px * taper, py - t * 0.05, bend);
      const shade = 0.56 + t * 0.48;
      colors[v * 3 + 0] = shade;
      colors[v * 3 + 1] = shade;
      colors[v * 3 + 2] = shade;
    }
    plane.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    plane.rotateX(tilt);
    plane.rotateY(angle);
    plane.translate(Math.sin(angle) * rad, -0.04, Math.cos(angle) * rad);
    plane.computeVertexNormals();
    parts.push(plane);
  }
  const merged = mergeGeoms(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

// ============================================================================
// COMPONENT
// ============================================================================

export const FinistereScatter: React.FC = () => {
  const oakTrunkRef = useRef<THREE.InstancedMesh | null>(null);
  const oakCanopyRef = useRef<THREE.InstancedMesh | null>(null);
  const pineTrunkRef = useRef<THREE.InstancedMesh | null>(null);
  const pineCanopyRef = useRef<THREE.InstancedMesh | null>(null);
  const graniteTorRef = useRef<THREE.InstancedMesh | null>(null);
  const quartzTorRef = useRef<THREE.InstancedMesh | null>(null);
  const ruinWallRef = useRef<THREE.InstancedMesh | null>(null);
  const floraTuftRef = useRef<THREE.InstancedMesh | null>(null);

  const lastChunkKeyRef = useRef<string>('');
  const activeColliderChunksRef = useRef<Set<string>>(new Set());

  // Preallocated scratch math objects (zero allocations inside useFrame / rebuild)
  const scratchRef = useRef({
    mat: new THREE.Matrix4(),
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    euler: new THREE.Euler(),
    scale: new THREE.Vector3(),
    color: new THREE.Color(),
    nextKeys: new Set<string>(),
    floraColors: [
      new THREE.Color('#6a4f62'), // 0: muted Breton purple-mauve heather
      new THREE.Color('#867437'), // 1: coastal ochre gorse
      new THREE.Color('#425641'), // 2: wet Yeun Elez peat sedge / reed
    ] as const,
  });

  const assets = useMemo(() => {
    const oakTrunkGeo = buildOakTrunkGeo();
    const oakCanopyGeo = buildOakCanopyGeo();
    const pineTrunkGeo = buildPineTrunkGeo();
    const pineCanopyGeo = buildPineCanopyGeo();
    const graniteTorGeo = buildCleavedTorGeo(
      0.86,
      0.72,
      0.78,
      10,
      601,
      '#4f575a',
      '#848b87',
      '#616d52'
    );
    const quartzTorGeo = buildCleavedTorGeo(
      0.82,
      0.92,
      0.66,
      9,
      619,
      '#949d98',
      '#cfd5cc',
      '#aeb5a1'
    );
    const ruinWallGeo = buildRuinWallGeo();
    const floraTuftGeo = buildFloraTuftGeo();

    const barkMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'wood',
      textureRepeat: 1.5,
      bumpScale: 0.055,
      rimColor: '#6f7e7f',
      rimStrength: 0.14,
    });
    const oakCanopyMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'hatch',
      hatchRepeat: 2,
      rimColor: '#7c8e7c',
      rimStrength: 0.16,
    });
    const pineCanopyMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'hatch',
      hatchRepeat: 2,
      rimColor: '#6e847b',
      rimStrength: 0.16,
    });
    const graniteMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'granite',
      textureRepeat: 1.5,
      bumpScale: 0.07,
      rimColor: '#8d9b98',
      rimStrength: 0.16,
    });
    const quartzMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'granite',
      textureRepeat: 1.8,
      bumpScale: 0.065,
      rimColor: '#d2dcd4',
      rimStrength: 0.3,
    });
    const ruinWallMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      textureKind: 'masonry',
      textureRepeat: [1.4, 1.0],
      bumpScale: 0.065,
      rimColor: '#82908e',
      rimStrength: 0.14,
    });
    const floraMat = createBdToonMaterial('#ffffff', {
      vertexColors: true,
      doubleSide: true,
      rimColor: '#78846a',
      rimStrength: 0.12,
    });

    return {
      oakTrunkGeo,
      oakCanopyGeo,
      pineTrunkGeo,
      pineCanopyGeo,
      graniteTorGeo,
      quartzTorGeo,
      ruinWallGeo,
      floraTuftGeo,
      barkMat,
      oakCanopyMat,
      pineCanopyMat,
      graniteMat,
      quartzMat,
      ruinWallMat,
      floraMat,
    };
  }, []);

  // Preallocate instanceColor attributes once on mount so setColorAt never reallocates mid-game
  useEffect(() => {
    const initColor = new THREE.Color('#ffffff');
    const preInit = (mesh: THREE.InstancedMesh | null, cap: number) => {
      if (!mesh) return;
      mesh.count = 0;
      for (let i = 0; i < cap; i++) {
        mesh.setColorAt(i, initColor);
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    preInit(graniteTorRef.current, CAP_GRANITE_TORS);
    preInit(quartzTorRef.current, CAP_QUARTZ_TORS);
    preInit(floraTuftRef.current, CAP_FLORA_TUFTS);

    const colliderSet = activeColliderChunksRef.current;
    return () => {
      colliderSet.forEach((key) => unregisterChunkColliders(key));
      colliderSet.clear();
      lastChunkKeyRef.current = '';
      assets.oakTrunkGeo.dispose();
      assets.oakCanopyGeo.dispose();
      assets.pineTrunkGeo.dispose();
      assets.pineCanopyGeo.dispose();
      assets.graniteTorGeo.dispose();
      assets.quartzTorGeo.dispose();
      assets.ruinWallGeo.dispose();
      assets.floraTuftGeo.dispose();
      assets.barkMat.dispose();
      assets.oakCanopyMat.dispose();
      assets.pineCanopyMat.dispose();
      assets.graniteMat.dispose();
      assets.quartzMat.dispose();
      assets.ruinWallMat.dispose();
      assets.floraMat.dispose();
    };
  }, [assets]);

  useFrame(() => {
    if (!isDemLoaded()) return;

    const mode = useGameStore.getState().mode;
    const focusX = mode === 'BOAT' ? runtimeState.boat.x : runtimeState.player.x;
    const focusZ = mode === 'BOAT' ? runtimeState.boat.z : runtimeState.player.z;

    const pcx = Math.floor((focusX - WORLD_MIN_X) / CHUNK_SIZE);
    const pcz = Math.floor((focusZ - WORLD_MIN_Z) / CHUNK_SIZE);
    const centerKey = `${pcx}_${pcz}`;
    if (centerKey === lastChunkKeyRef.current) return;

    const oakTrunk = oakTrunkRef.current;
    const oakCanopy = oakCanopyRef.current;
    const pineTrunk = pineTrunkRef.current;
    const pineCanopy = pineCanopyRef.current;
    const graniteTor = graniteTorRef.current;
    const quartzTor = quartzTorRef.current;
    const ruinWall = ruinWallRef.current;
    const floraTuft = floraTuftRef.current;
    if (
      !oakTrunk ||
      !oakCanopy ||
      !pineTrunk ||
      !pineCanopy ||
      !graniteTor ||
      !quartzTor ||
      !ruinWall ||
      !floraTuft
    ) {
      return;
    }

    lastChunkKeyRef.current = centerKey;
    const sc = scratchRef.current;
    const nextKeys = sc.nextKeys;
    nextKeys.clear();

    let nOaks = 0;
    let nPines = 0;
    let nGranite = 0;
    let nQuartz = 0;
    let nWalls = 0;
    let nFlora = 0;

    for (let oi = 0; oi < SORTED_CHUNK_OFFSETS.length; oi++) {
      const dx = SORTED_CHUNK_OFFSETS[oi][0];
      const dz = SORTED_CHUNK_OFFSETS[oi][1];
      const cx = pcx + dx;
      const cz = pcz + dz;
      if (cx < 0 || cx >= CHUNKS_X || cz < 0 || cz >= CHUNKS_Z) continue;

      const data = generateChunkScatter(cx, cz);

      // Register dynamic colliders inside tight radius 1 ring (3x3 = 240x240m)
      if (Math.abs(dx) <= COLLIDER_RING_RADIUS && Math.abs(dz) <= COLLIDER_RING_RADIUS) {
        nextKeys.add(data.chunkKey);
        if (!activeColliderChunksRef.current.has(data.chunkKey)) {
          registerChunkColliders(data.chunkKey, data.colliderSpecs);
          activeColliderChunksRef.current.add(data.chunkKey);
        }
      }

      // 1. Oaks (trunk + canopy)
      for (let i = 0; i < data.oaks.length && nOaks < CAP_OAKS; i++) {
        const o = data.oaks[i];
        sc.pos.set(o.x, o.y, o.z);
        sc.euler.set(o.tiltX, o.yaw, o.tiltZ);
        sc.quat.setFromEuler(sc.euler);
        sc.scale.setScalar(o.scale);
        sc.mat.compose(sc.pos, sc.quat, sc.scale);
        oakTrunk.setMatrixAt(nOaks, sc.mat);
        oakCanopy.setMatrixAt(nOaks, sc.mat);
        nOaks++;
      }

      // 2. Pines (trunk + canopy)
      for (let i = 0; i < data.pines.length && nPines < CAP_PINES; i++) {
        const p = data.pines[i];
        sc.pos.set(p.x, p.y, p.z);
        sc.euler.set(p.tiltX, p.yaw, p.tiltZ);
        sc.quat.setFromEuler(sc.euler);
        sc.scale.setScalar(p.scale);
        sc.mat.compose(sc.pos, sc.quat, sc.scale);
        pineTrunk.setMatrixAt(nPines, sc.mat);
        pineCanopy.setMatrixAt(nPines, sc.mat);
        nPines++;
      }

      // 3. Granite tors (embed slightly into slopes so hillside boulders stay anchored)
      for (let i = 0; i < data.graniteTors.length && nGranite < CAP_GRANITE_TORS; i++) {
        const t = data.graniteTors[i];
        sc.pos.set(t.x, t.y - t.sy * 0.24, t.z);
        sc.euler.set(t.rx, t.ry, t.rz);
        sc.quat.setFromEuler(sc.euler);
        sc.scale.set(t.sx, t.sy, t.sz);
        sc.mat.compose(sc.pos, sc.quat, sc.scale);
        graniteTor.setMatrixAt(nGranite, sc.mat);
        sc.color.setRGB(t.tint, t.tint * 0.99, t.tint * 0.97);
        graniteTor.setColorAt(nGranite, sc.color);
        nGranite++;
      }

      // 4. Quartzite highland tors (embed slightly into slopes)
      for (let i = 0; i < data.quartzTors.length && nQuartz < CAP_QUARTZ_TORS; i++) {
        const t = data.quartzTors[i];
        sc.pos.set(t.x, t.y - t.sy * 0.28, t.z);
        sc.euler.set(t.rx, t.ry, t.rz);
        sc.quat.setFromEuler(sc.euler);
        sc.scale.set(t.sx, t.sy, t.sz);
        sc.mat.compose(sc.pos, sc.quat, sc.scale);
        quartzTor.setMatrixAt(nQuartz, sc.mat);
        sc.color.setRGB(t.tint * 0.98, t.tint, t.tint * 0.98);
        quartzTor.setColorAt(nQuartz, sc.color);
        nQuartz++;
      }

      // 5. Dry-stone ruin wall segments (match chunkScatter ax/az/bx/bz using yaw = -inst.yaw)
      for (let i = 0; i < data.ruinWalls.length && nWalls < CAP_RUIN_WALLS; i++) {
        const w = data.ruinWalls[i];
        sc.pos.set(w.x, w.y, w.z);
        sc.euler.set(0, -w.yaw, 0);
        sc.quat.setFromEuler(sc.euler);
        sc.scale.set(w.len, w.h, 1.0);
        sc.mat.compose(sc.pos, sc.quat, sc.scale);
        ruinWall.setMatrixAt(nWalls, sc.mat);
        nWalls++;
      }

      // 6. Heather, gorse & peat sedge tufts within radius 2
      if (Math.abs(dx) <= FLORA_RING_RADIUS && Math.abs(dz) <= FLORA_RING_RADIUS) {
        for (let i = 0; i < data.floraTufts.length && nFlora < CAP_FLORA_TUFTS; i++) {
          const f = data.floraTufts[i];
          sc.pos.set(f.x, f.y, f.z);
          sc.euler.set(0, f.yaw, 0);
          sc.quat.setFromEuler(sc.euler);
          const hScale = f.kind === 2 ? f.scale * 1.45 : f.scale;
          sc.scale.set(f.scale, hScale, f.scale);
          sc.mat.compose(sc.pos, sc.quat, sc.scale);
          floraTuft.setMatrixAt(nFlora, sc.mat);
          floraTuft.setColorAt(nFlora, sc.floraColors[f.kind]);
          nFlora++;
        }
      }
    }

    // Evict chunks that left collider radius 1
    activeColliderChunksRef.current.forEach((key) => {
      if (!nextKeys.has(key)) {
        unregisterChunkColliders(key);
        activeColliderChunksRef.current.delete(key);
      }
    });

    oakTrunk.count = nOaks;
    oakCanopy.count = nOaks;
    pineTrunk.count = nPines;
    pineCanopy.count = nPines;
    graniteTor.count = nGranite;
    quartzTor.count = nQuartz;
    ruinWall.count = nWalls;
    floraTuft.count = nFlora;

    oakTrunk.instanceMatrix.needsUpdate = true;
    oakCanopy.instanceMatrix.needsUpdate = true;
    pineTrunk.instanceMatrix.needsUpdate = true;
    pineCanopy.instanceMatrix.needsUpdate = true;
    graniteTor.instanceMatrix.needsUpdate = true;
    quartzTor.instanceMatrix.needsUpdate = true;
    ruinWall.instanceMatrix.needsUpdate = true;
    floraTuft.instanceMatrix.needsUpdate = true;

    if (graniteTor.instanceColor) graniteTor.instanceColor.needsUpdate = true;
    if (quartzTor.instanceColor) quartzTor.instanceColor.needsUpdate = true;
    if (floraTuft.instanceColor) floraTuft.instanceColor.needsUpdate = true;
  });

  return (
    <group name="finistere_scatter">
      <instancedMesh
        ref={oakTrunkRef}
        args={[assets.oakTrunkGeo, assets.barkMat, CAP_OAKS]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={oakCanopyRef}
        args={[assets.oakCanopyGeo, assets.oakCanopyMat, CAP_OAKS]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={pineTrunkRef}
        args={[assets.pineTrunkGeo, assets.barkMat, CAP_PINES]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={pineCanopyRef}
        args={[assets.pineCanopyGeo, assets.pineCanopyMat, CAP_PINES]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={graniteTorRef}
        args={[assets.graniteTorGeo, assets.graniteMat, CAP_GRANITE_TORS]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={quartzTorRef}
        args={[assets.quartzTorGeo, assets.quartzMat, CAP_QUARTZ_TORS]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={ruinWallRef}
        args={[assets.ruinWallGeo, assets.ruinWallMat, CAP_RUIN_WALLS]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={floraTuftRef}
        args={[assets.floraTuftGeo, assets.floraMat, CAP_FLORA_TUFTS]}
        castShadow={false}
        receiveShadow
        frustumCulled={false}
      />
    </group>
  );
};
