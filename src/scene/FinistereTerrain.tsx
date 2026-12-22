import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  CHUNKS_X,
  CHUNKS_Z,
  CHUNK_SIZE,
  CORE_MAX_X,
  CORE_MAX_Z,
  CORE_MIN_X,
  CORE_MIN_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  getTerrainHeight,
} from '../config/crozonWorld';
import { createBretonTerrainMaterial } from '../engine/shaders/bdMaterials';
import { runtimeState, useGameStore } from '../state/gameStore';

const SKIRT_DROP = 4.5;
const LOD0_DIST = 145;
const LOD0_HYST = 160;
const LOD1_DIST = 360;
const LOD1_HYST = 385;
const MAX_REBUILDS_PER_FRAME = 4;
const TELEPORT_JUMP_DIST_SQ = 40 * 40;

type TerrainLod = 0 | 1 | 2;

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

// Continuous beaten-earth Breton country road & coastal footpath (exact V10 core segments)
const MAIN_ROAD_POINTS: Array<[number, number]> = [
  [-2.0, 100.5], // Hameau de Ker-Ys Spawn
  [-3.2, 95.2],
  [-4.2, 89.2],  // Crossroads Signpost
  [-4.0, 81.0],
  [-4.0, 73.2],  // Stone Arch Bridge over Ruisseau de Ker-Ys
  [-4.8, 64.5],
  [-8.0, 56.5],  // Tumulus des Landes Barrow clearing
  [-9.6, 45.5],
  [-10.0, 34.5], // Coastal Overlook
  [-12.2, 27.5],
  [-13.5, 22.0], // Cove Beach
  [-15.2, 18.0],
  [-17.2, 14.2], // Spectral Breach Dolmen
  [-20.4, 11.2],
  [-23.2, 7.8],  // Runic Menhir Bluff
];

// Secondary hamlet square, barrow portal, pier & chapel branches (exact V10 core segments)
const BRANCH_SEGMENTS: Array<[number, number, number, number]> = [
  [-2.0, 100.5, 2.2, 95.8],   // Spawn -> Hamlet Hearth
  [2.2, 95.8, 4.4, 94.8],     // Hearth -> Katell
  [-3.2, 95.2, 2.2, 95.8],    // Lane -> Hearth cross
  [-8.0, 56.5, -11.4, 54.5],  // Barrow clearing -> Tumulus east portal
  [-13.5, 22.0, -9.5, 19.8],  // Cove Beach -> Pier approach
  [-9.5, 19.8, -5.8, 16.8],   // Pier approach -> Boarding Pier
  [17.4, -13.4, 21.2, -17.8], // Chapel Pier -> Chapel stairs
];

function getDistanceToCliffTrail(x: number, z: number): number {
  let minD = 999;
  for (let i = 0; i < MAIN_ROAD_POINTS.length - 1; i++) {
    const [ax, az] = MAIN_ROAD_POINTS[i];
    const [bx, bz] = MAIN_ROAD_POINTS[i + 1];
    const d = distToSegment2D(x, z, ax, az, bx, bz);
    if (d < minD) minD = d;
  }
  for (let i = 0; i < BRANCH_SEGMENTS.length; i++) {
    const [ax, az, bx, bz] = BRANCH_SEGMENTS[i];
    const d = distToSegment2D(x, z, ax, az, bx, bz);
    if (d < minD) minD = d;
  }
  return minD;
}

function getSegmentsForChunk(lod: TerrainLod, overlapsCore: boolean): number {
  if (lod === 0) return overlapsCore ? 80 : 64;
  if (lod === 1) return 24;
  return 8;
}

/**
 * Builds a single chunk BufferGeometry with:
 * - Analytical central-difference normals from getTerrainHeight (zero seams across chunk borders!)
 * - Exact V10 core `aTrail` footpath mask gated inside the core region
 * - Outward-wound 4.5m vertical perimeter skirt hiding LOD T-junctions cleanly
 */
function buildChunkGeometry(
  minX: number,
  minZ: number,
  lod: TerrainLod,
  overlapsCore: boolean
): THREE.BufferGeometry {
  const segs = getSegmentsForChunk(lod, overlapsCore);
  const row = segs + 1;
  const topVertCount = row * row;
  const skirtVertCount = 4 * row;
  const totalVerts = topVertCount + skirtVertCount;

  const topTriCount = segs * segs * 2;
  const skirtTriCount = 4 * segs * 2;
  const indices = new Uint16Array((topTriCount + skirtTriCount) * 3);

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const trails = new Float32Array(totalVerts);

  const eps = lod === 0 ? 0.5 : 1.2;
  const step = CHUNK_SIZE / segs;

  const trailMinX = CORE_MIN_X - 4.0;
  const trailMaxX = CORE_MAX_X + 4.0;
  const trailMinZ = CORE_MIN_Z - 4.0;
  const trailMaxZ = CORE_MAX_Z + 4.0;

  // 1. Top surface vertices
  for (let iz = 0; iz <= segs; iz++) {
    const wz = minZ + iz * step;
    const rowOff = iz * row;
    const inTrailZ = overlapsCore && wz >= trailMinZ && wz <= trailMaxZ;

    for (let ix = 0; ix <= segs; ix++) {
      const wx = minX + ix * step;
      const vi = rowOff + ix;
      const wy = getTerrainHeight(wx, wz);

      const hL = getTerrainHeight(wx - eps, wz);
      const hR = getTerrainHeight(wx + eps, wz);
      const hD = getTerrainHeight(wx, wz - eps);
      const hU = getTerrainHeight(wx, wz + eps);
      let nx = hL - hR;
      let ny = 2.0 * eps;
      let nz = hD - hU;
      const invLen = 1.0 / (Math.hypot(nx, ny, nz) || 1.0);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const p3 = vi * 3;
      positions[p3] = wx;
      positions[p3 + 1] = wy;
      positions[p3 + 2] = wz;

      normals[p3] = nx;
      normals[p3 + 1] = ny;
      normals[p3 + 2] = nz;

      if (inTrailZ && wy > 1.15 && wx >= trailMinX && wx <= trailMaxX) {
        const d = getDistanceToCliffTrail(wx, wz);
        const m = Math.max(0.0, 1.0 - d / 2.35);
        trails[vi] = m * m;
      } else {
        trails[vi] = 0.0;
      }
    }
  }

  // 2. Top surface indices (CCW facing +Y)
  let ii = 0;
  for (let iz = 0; iz < segs; iz++) {
    const r0 = iz * row;
    const r1 = (iz + 1) * row;
    for (let ix = 0; ix < segs; ix++) {
      const a = r0 + ix;
      const b = r1 + ix;
      const c = r0 + ix + 1;
      const d = r1 + ix + 1;
      indices[ii++] = a;
      indices[ii++] = b;
      indices[ii++] = c;
      indices[ii++] = c;
      indices[ii++] = b;
      indices[ii++] = d;
    }
  }

  // 3. Perimeter skirt vertices (-SKIRT_DROP below each boundary edge) & outward-facing quads
  const copySkirtVert = (srcVi: number, dstVi: number) => {
    const s3 = srcVi * 3;
    const d3 = dstVi * 3;
    positions[d3] = positions[s3];
    positions[d3 + 1] = positions[s3 + 1] - SKIRT_DROP;
    positions[d3 + 2] = positions[s3 + 2];
    normals[d3] = normals[s3];
    normals[d3 + 1] = normals[s3 + 1];
    normals[d3 + 2] = normals[s3 + 2];
    trails[dstVi] = trails[srcVi];
  };

  // North edge (iz = 0, outward -Z)
  const northBase = topVertCount;
  for (let ix = 0; ix <= segs; ix++) {
    copySkirtVert(ix, northBase + ix);
  }
  for (let ix = 0; ix < segs; ix++) {
    const t0 = ix;
    const t1 = ix + 1;
    const b0 = northBase + ix;
    const b1 = northBase + ix + 1;
    indices[ii++] = t0;
    indices[ii++] = t1;
    indices[ii++] = b0;
    indices[ii++] = t1;
    indices[ii++] = b1;
    indices[ii++] = b0;
  }

  // South edge (iz = segs, outward +Z)
  const southBase = northBase + row;
  const southTopRow = segs * row;
  for (let ix = 0; ix <= segs; ix++) {
    copySkirtVert(southTopRow + ix, southBase + ix);
  }
  for (let ix = 0; ix < segs; ix++) {
    const t0 = southTopRow + ix;
    const t1 = southTopRow + ix + 1;
    const b0 = southBase + ix;
    const b1 = southBase + ix + 1;
    indices[ii++] = t0;
    indices[ii++] = b0;
    indices[ii++] = t1;
    indices[ii++] = t1;
    indices[ii++] = b0;
    indices[ii++] = b1;
  }

  // West edge (ix = 0, outward -X)
  const westBase = southBase + row;
  for (let iz = 0; iz <= segs; iz++) {
    copySkirtVert(iz * row, westBase + iz);
  }
  for (let iz = 0; iz < segs; iz++) {
    const t0 = iz * row;
    const t1 = (iz + 1) * row;
    const b0 = westBase + iz;
    const b1 = westBase + iz + 1;
    indices[ii++] = t0;
    indices[ii++] = b0;
    indices[ii++] = t1;
    indices[ii++] = t1;
    indices[ii++] = b0;
    indices[ii++] = b1;
  }

  // East edge (ix = segs, outward +X)
  const eastBase = westBase + row;
  for (let iz = 0; iz <= segs; iz++) {
    copySkirtVert(iz * row + segs, eastBase + iz);
  }
  for (let iz = 0; iz < segs; iz++) {
    const t0 = iz * row + segs;
    const t1 = (iz + 1) * row + segs;
    const b0 = eastBase + iz;
    const b1 = eastBase + iz + 1;
    indices[ii++] = t0;
    indices[ii++] = t1;
    indices[ii++] = b0;
    indices[ii++] = t1;
    indices[ii++] = b1;
    indices[ii++] = b0;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('aTrail', new THREE.BufferAttribute(trails, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

interface ChunkEntry {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  overlapsCore: boolean;
  currentLod: TerrainLod;
  desiredLod: TerrainLod;
  dist: number;
  mesh: THREE.Mesh;
}

function distanceToChunkBox(fx: number, fz: number, chunk: ChunkEntry): number {
  const dx = Math.max(0, chunk.minX - fx, fx - chunk.maxX);
  const dz = Math.max(0, chunk.minZ - fz, fz - chunk.maxZ);
  return Math.hypot(dx, dz);
}

function computeDesiredLod(dist: number, currentLod: TerrainLod): TerrainLod {
  if (currentLod === 0) {
    if (dist <= LOD0_HYST) return 0;
    return dist < LOD1_DIST ? 1 : 2;
  }
  if (currentLod === 1) {
    if (dist < LOD0_DIST) return 0;
    return dist <= LOD1_HYST ? 1 : 2;
  }
  if (dist < LOD0_DIST) return 0;
  return dist < LOD1_DIST ? 1 : 2;
}

/**
 * 16x16 Chunked LOD Finistère Terrain (1,280 x 1,280m):
 * - LOD 0 (<145m): 64x64 segs (80x80 segs on V10 core chunks for razor-sharp cove & bridge arch)
 * - LOD 1 (145..360m): 24x24 segs
 * - LOD 2 (>=360m): 8x8 segs
 * - Crack-hiding -4.5m perimeter skirts & analytical central-difference normals (zero lighting seams!)
 * - Incremental upgrades (<= 4 rebuilds/frame) with synchronous ring swap on mount & fast-travel jumps (>40m)
 */
export const FinistereTerrain: React.FC = () => {
  const groupRef = useRef<THREE.Group>(null);
  const chunksRef = useRef<ChunkEntry[]>([]);
  const pendingRef = useRef<ChunkEntry[]>([]);
  const lastFocusRef = useRef<{ x: number; z: number }>({ x: 0, z: 0 });
  const materialRef = useRef<THREE.MeshToonMaterial | null>(null);

  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;

    const material = createBretonTerrainMaterial();
    materialRef.current = material;

    const isBoat = useGameStore.getState().mode === 'BOAT';
    const initX = isBoat ? runtimeState.boat.x : runtimeState.player.x;
    const initZ = isBoat ? runtimeState.boat.z : runtimeState.player.z;
    lastFocusRef.current.x = initX;
    lastFocusRef.current.z = initZ;

    const entries: ChunkEntry[] = [];
    for (let cz = 0; cz < CHUNKS_Z; cz++) {
      const minZ = WORLD_MIN_Z + cz * CHUNK_SIZE;
      const maxZ = minZ + CHUNK_SIZE;
      for (let cx = 0; cx < CHUNKS_X; cx++) {
        const minX = WORLD_MIN_X + cx * CHUNK_SIZE;
        const maxX = minX + CHUNK_SIZE;
        const overlapsCore =
          maxX >= CORE_MIN_X - 4.0 &&
          minX <= CORE_MAX_X + 4.0 &&
          maxZ >= CORE_MIN_Z - 4.0 &&
          minZ <= CORE_MAX_Z + 4.0;

        const baseGeo = buildChunkGeometry(minX, minZ, 2, overlapsCore);
        const mesh = new THREE.Mesh(baseGeo, material);
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();

        const entry: ChunkEntry = {
          minX,
          minZ,
          maxX,
          maxZ,
          overlapsCore,
          currentLod: 2,
          desiredLod: 2,
          dist: 0,
          mesh,
        };
        const dist = distanceToChunkBox(initX, initZ, entry);
        entry.dist = dist;
        const targetLod = computeDesiredLod(dist, 2);
        entry.desiredLod = targetLod;
        if (targetLod !== 2) {
          const oldGeo = mesh.geometry;
          mesh.geometry = buildChunkGeometry(minX, minZ, targetLod, overlapsCore);
          oldGeo.dispose();
          entry.currentLod = targetLod;
        }

        group.add(mesh);
        entries.push(entry);
      }
    }

    chunksRef.current = entries;

    return () => {
      for (let i = 0; i < entries.length; i++) {
        const m = entries[i].mesh;
        group.remove(m);
        m.geometry.dispose();
      }
      chunksRef.current = [];
      pendingRef.current = [];
      material.dispose();
      materialRef.current = null;
    };
  }, []);

  useFrame(() => {
    const entries = chunksRef.current;
    if (entries.length === 0) return;

    const isBoat = useGameStore.getState().mode === 'BOAT';
    const fx = isBoat ? runtimeState.boat.x : runtimeState.player.x;
    const fz = isBoat ? runtimeState.boat.z : runtimeState.player.z;

    const jumpDx = fx - lastFocusRef.current.x;
    const jumpDz = fz - lastFocusRef.current.z;
    const isLargeJump = jumpDx * jumpDx + jumpDz * jumpDz > TELEPORT_JUMP_DIST_SQ;
    lastFocusRef.current.x = fx;
    lastFocusRef.current.z = fz;

    const pending = pendingRef.current;
    pending.length = 0;

    for (let i = 0; i < entries.length; i++) {
      const c = entries[i];
      const dist = distanceToChunkBox(fx, fz, c);
      c.dist = dist;
      const nextLod = computeDesiredLod(dist, c.currentLod);
      c.desiredLod = nextLod;
      if (nextLod !== c.currentLod) {
        if (isLargeJump) {
          const oldGeo = c.mesh.geometry;
          c.mesh.geometry = buildChunkGeometry(c.minX, c.minZ, nextLod, c.overlapsCore);
          oldGeo.dispose();
          c.currentLod = nextLod;
        } else {
          pending.push(c);
        }
      }
    }

    if (pending.length === 0) return;

    // Prioritize upgrades (desiredLod < currentLod) closest to player first, then downgrades
    pending.sort((a, b) => {
      const aUpgrade = a.desiredLod < a.currentLod ? 0 : 1;
      const bUpgrade = b.desiredLod < b.currentLod ? 0 : 1;
      if (aUpgrade !== bUpgrade) return aUpgrade - bUpgrade;
      if (a.desiredLod !== b.desiredLod) return a.desiredLod - b.desiredLod;
      return a.dist - b.dist;
    });

    const limit = Math.min(MAX_REBUILDS_PER_FRAME, pending.length);
    for (let i = 0; i < limit; i++) {
      const c = pending[i];
      const oldGeo = c.mesh.geometry;
      c.mesh.geometry = buildChunkGeometry(c.minX, c.minZ, c.desiredLod, c.overlapsCore);
      oldGeo.dispose();
      c.currentLod = c.desiredLod;
    }
  });

  return <group ref={groupRef} />;
};

export default FinistereTerrain;
