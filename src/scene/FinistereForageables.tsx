import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  FORAGE_MATERIALS,
  FORAGE_NODES,
  getForageNodePosition,
  type ForageMaterialId,
  type ForageNodeDef,
} from '../config/foraging';
import {
  createBdToonMaterial,
  createInkOutlineMaterial,
} from '../engine/shaders/bdMaterials';
import { runtimeState, useGameStore } from '../state/gameStore';

// ============================================================================
// REGIONAL FORAGEABLE CLUSTERS (V15)
// Stylized low-poly Franco-Belgian BD dark-fantasy geometry grounded on DEM.
// Zero per-frame allocations, distance-culled, guarded toNonIndexed(), full GPU disposal.
// ============================================================================

const CULL_DIST_SQ = 96 * 96;
const GLINT_DIST = 20;
const GLINT_DIST_SQ = GLINT_DIST * GLINT_DIST;

interface ColoredPart {
  geo: THREE.BufferGeometry;
  color: string;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Merges multiple sub-geometries into a single non-indexed vertex-colored BufferGeometry.
 * Disposes every input sub-geometry immediately after merging.
 */
function mergeColoredParts(parts: ColoredPart[]): THREE.BufferGeometry {
  const prepared: Array<{ geo: THREE.BufferGeometry; col: THREE.Color }> = [];
  let totalVerts = 0;

  for (let p = 0; p < parts.length; p++) {
    const src = parts[p].geo;
    const nonIdx = src.index ? src.toNonIndexed() : src.clone();
    src.dispose();
    if (!nonIdx.attributes.normal) {
      nonIdx.computeVertexNormals();
    }
    totalVerts += nonIdx.attributes.position.count;
    prepared.push({ geo: nonIdx, col: new THREE.Color(parts[p].color) });
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (let p = 0; p < prepared.length; p++) {
    const { geo, col } = prepared[p];
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uv = geo.attributes.uv;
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

      colors[vi * 3 + 0] = col.r;
      colors[vi * 3 + 1] = col.g;
      colors[vi * 3 + 2] = col.b;
    }

    offset += count;
    geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  return merged;
}

function buildHeatherGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  // Mossy coastal granite rock cushion anchoring the tuft
  const baseRock = new THREE.DodecahedronGeometry(0.32, 0);
  baseRock.scale(1.22, 0.42, 1.08);
  baseRock.translate(0, 0.1, 0);
  parts.push({ geo: baseRock, color: '#4c5452' });

  // Low dark-green moor foliage collar
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.25;
    const leaf = new THREE.ConeGeometry(0.11, 0.34, 4);
    leaf.rotateZ(0.68);
    leaf.rotateY(ang);
    leaf.translate(Math.cos(ang) * 0.22, 0.16, Math.sin(ang) * 0.22);
    parts.push({ geo: leaf, color: i % 2 === 0 ? '#3e4f38' : '#4d6044' });
  }

  // Radiating woody heather stems & purple flower spikes
  const spikeCount = 9;
  for (let i = 0; i < spikeCount; i++) {
    const ang = (i / spikeCount) * Math.PI * 2 + (i % 3) * 0.18;
    const ring = i < 3 ? 0.08 : 0.21;
    const h = i < 3 ? 0.56 : 0.44 + (i % 2) * 0.08;
    const tilt = i < 3 ? 0.16 : 0.36 + (i % 3) * 0.06;

    const stem = new THREE.CylinderGeometry(0.014, 0.024, h * 0.62, 5);
    stem.translate(0, h * 0.31, 0);
    stem.rotateZ(tilt);
    stem.rotateY(ang);
    stem.translate(Math.cos(ang) * ring, 0.1, Math.sin(ang) * ring);
    parts.push({ geo: stem, color: '#4b3b30' });

    const bloom = new THREE.ConeGeometry(0.058, h * 0.54, 5);
    bloom.translate(0, h * 0.72, 0);
    bloom.rotateZ(tilt);
    bloom.rotateY(ang);
    bloom.translate(Math.cos(ang) * ring, 0.1, Math.sin(ang) * ring);
    parts.push({
      geo: bloom,
      color: i % 3 === 0 ? '#b969aa' : i % 3 === 1 ? '#934c88' : '#7a3c70',
    });
  }

  return mergeColoredParts(parts);
}

function buildPeatGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  // Damp bog earth mound
  const mound = new THREE.CylinderGeometry(0.4, 0.52, 0.16, 7);
  mound.translate(0, 0.07, 0);
  parts.push({ geo: mound, color: '#27231e' });

  // Stacked hand-cut Breton peat turves (mottes de tourbe)
  const blockSpecs: Array<{
    pos: [number, number, number];
    rot: [number, number, number];
    size: [number, number, number];
    color: string;
  }> = [
    { pos: [-0.14, 0.19, 0.06], rot: [0.04, 0.22, -0.05], size: [0.3, 0.13, 0.17], color: '#2c2520' },
    { pos: [0.15, 0.19, -0.05], rot: [-0.05, -0.35, 0.06], size: [0.29, 0.13, 0.18], color: '#352d26' },
    { pos: [0.02, 0.2, 0.17], rot: [0.08, 0.65, 0.04], size: [0.27, 0.12, 0.16], color: '#25201b' },
    { pos: [-0.03, 0.32, 0.02], rot: [-0.06, -0.18, 0.08], size: [0.31, 0.13, 0.17], color: '#3b322b' },
    { pos: [0.08, 0.43, -0.02], rot: [0.12, 0.48, -0.14], size: [0.26, 0.11, 0.15], color: '#2c2620' },
  ];

  for (let i = 0; i < blockSpecs.length; i++) {
    const s = blockSpecs[i];
    const box = new THREE.BoxGeometry(s.size[0], s.size[1], s.size[2]);
    box.rotateX(s.rot[0]);
    box.rotateY(s.rot[1]);
    box.rotateZ(s.rot[2]);
    box.translate(s.pos[0], s.pos[1], s.pos[2]);
    parts.push({ geo: box, color: s.color });
  }

  // Mossy bog-emerald lichen caps & angled marsh-rush blades
  const mossCap = new THREE.DodecahedronGeometry(0.14, 0);
  mossCap.scale(1.3, 0.45, 1.0);
  mossCap.translate(-0.18, 0.27, 0.08);
  parts.push({ geo: mossCap, color: '#456f5c' });

  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.4;
    const reed = new THREE.ConeGeometry(0.026, 0.46 + (i % 2) * 0.12, 3);
    reed.translate(0, 0.22, 0);
    reed.rotateZ(0.28 + (i % 3) * 0.08);
    reed.rotateY(ang);
    reed.translate(Math.cos(ang) * 0.26, 0.08, Math.sin(ang) * 0.26);
    parts.push({ geo: reed, color: i % 2 === 0 ? '#4e7d68' : '#3a5d4f' });
  }

  // Weathered wooden marker peg driven beside the peat stack
  const peg = new THREE.CylinderGeometry(0.022, 0.028, 0.42, 5);
  peg.rotateZ(-0.22);
  peg.translate(-0.3, 0.24, -0.16);
  parts.push({ geo: peg, color: '#644f39' });

  return mergeColoredParts(parts);
}

function buildSaltGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  // Flat dark-slate tidal rock basin holding the salt crust
  const rock = new THREE.CylinderGeometry(0.42, 0.5, 0.14, 7);
  rock.translate(0, 0.06, 0);
  parts.push({ geo: rock, color: '#39464e' });

  // Pale rime salt crust bed
  const crust = new THREE.CylinderGeometry(0.32, 0.36, 0.06, 6);
  crust.translate(0, 0.13, 0);
  parts.push({ geo: crust, color: '#9ab6c8' });

  // Radiating hexagonal Iroise salt crystal prisms with pointed terminations
  const crystalSpecs: Array<{
    x: number;
    z: number;
    h: number;
    r: number;
    rx: number;
    rz: number;
    color: string;
  }> = [
    { x: 0.0, z: 0.0, h: 0.48, r: 0.085, rx: 0.06, rz: -0.05, color: '#d8ebf5' },
    { x: 0.14, z: 0.07, h: 0.38, r: 0.068, rx: 0.18, rz: -0.34, color: '#b7d2e2' },
    { x: -0.13, z: 0.11, h: 0.35, r: 0.064, rx: 0.28, rz: 0.32, color: '#cce2ef' },
    { x: -0.09, z: -0.14, h: 0.41, r: 0.07, rx: -0.32, rz: 0.22, color: '#e4f2f9' },
    { x: 0.12, z: -0.12, h: 0.3, r: 0.058, rx: -0.26, rz: -0.36, color: '#9ec0d5' },
    { x: -0.22, z: -0.02, h: 0.24, r: 0.05, rx: -0.08, rz: 0.54, color: '#bad5e6' },
    { x: 0.03, z: 0.2, h: 0.25, r: 0.052, rx: 0.48, rz: -0.06, color: '#cfe4f0' },
  ];

  for (let i = 0; i < crystalSpecs.length; i++) {
    const c = crystalSpecs[i];
    const shaft = new THREE.CylinderGeometry(c.r * 0.82, c.r, c.h * 0.76, 6);
    shaft.translate(0, c.h * 0.38, 0);
    shaft.rotateX(c.rx);
    shaft.rotateZ(c.rz);
    shaft.translate(c.x, 0.12, c.z);
    parts.push({ geo: shaft, color: c.color });

    const tip = new THREE.ConeGeometry(c.r * 0.82, c.h * 0.32, 6);
    tip.translate(0, c.h * 0.9, 0);
    tip.rotateX(c.rx);
    tip.rotateZ(c.rz);
    tip.translate(c.x, 0.12, c.z);
    parts.push({ geo: tip, color: '#eef7fc' });
  }

  return mergeColoredParts(parts);
}

function buildAppleBasketGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  // Weathered woven Breton wicker/oak harvest basket
  const basket = new THREE.CylinderGeometry(0.29, 0.22, 0.32, 8);
  basket.translate(0, 0.16, 0);
  parts.push({ geo: basket, color: '#6b4e31' });

  // Dark wrought-iron rim & lower hoop
  const topRim = new THREE.TorusGeometry(0.285, 0.024, 5, 8);
  topRim.rotateX(Math.PI * 0.5);
  topRim.translate(0, 0.31, 0);
  parts.push({ geo: topRim, color: '#2b2826' });

  const midHoop = new THREE.TorusGeometry(0.255, 0.016, 4, 8);
  midHoop.rotateX(Math.PI * 0.5);
  midHoop.translate(0, 0.15, 0);
  parts.push({ geo: midHoop, color: '#3b332c' });

  // Gnarled fallen orchard bough leaning beside the basket
  const bough = new THREE.CylinderGeometry(0.032, 0.048, 0.62, 5);
  bough.rotateZ(1.12);
  bough.rotateY(0.42);
  bough.translate(0.24, 0.18, -0.14);
  parts.push({ geo: bough, color: '#4c3a29' });

  // Orchard leaves on the bough
  for (let i = 0; i < 4; i++) {
    const leaf = new THREE.ConeGeometry(0.075, 0.18, 4);
    leaf.rotateZ(0.65 + i * 0.25);
    leaf.rotateY(i * 1.15);
    leaf.translate(0.32 + (i % 2) * 0.1, 0.24 + i * 0.05, -0.16 + (i % 2) * 0.08);
    parts.push({ geo: leaf, color: i % 2 === 0 ? '#455e3a' : '#587447' });
  }

  // Faceted low-poly russet & crimson Ker-Ys cider apples (Dodecahedron detail 0, NOT smooth spheres)
  const appleSpecs: Array<{ pos: [number, number, number]; s: number; color: string }> = [
    { pos: [-0.09, 0.34, 0.07], s: 0.078, color: '#cc6830' },
    { pos: [0.09, 0.35, 0.06], s: 0.082, color: '#a83c26' },
    { pos: [0.0, 0.35, -0.1], s: 0.08, color: '#dc853c' },
    { pos: [-0.12, 0.34, -0.07], s: 0.072, color: '#9c3624' },
    { pos: [0.11, 0.33, -0.08], s: 0.074, color: '#c86e33' },
    { pos: [0.0, 0.43, 0.01], s: 0.084, color: '#df7d35' },
    // Fallen apples resting in the grass beside the basket
    { pos: [-0.34, 0.07, 0.16], s: 0.075, color: '#b54629' },
    { pos: [0.32, 0.07, 0.19], s: 0.07, color: '#d77a38' },
  ];

  for (let i = 0; i < appleSpecs.length; i++) {
    const a = appleSpecs[i];
    const apple = new THREE.DodecahedronGeometry(a.s, 0);
    apple.scale(1.06, 0.92, 1.06);
    apple.translate(a.pos[0], a.pos[1], a.pos[2]);
    parts.push({ geo: apple, color: a.color });
  }

  return mergeColoredParts(parts);
}

/**
 * Crisp 4-point Franco-Belgian diamond star glint (two crossed flat diamonds, zero spheres).
 */
function buildStarGlintGeometry(): THREE.BufferGeometry {
  const quadA = new THREE.PlaneGeometry(0.24, 0.24);
  quadA.rotateZ(Math.PI * 0.25);

  const quadB = new THREE.PlaneGeometry(0.24, 0.24);
  quadB.rotateZ(Math.PI * 0.25);
  quadB.rotateY(Math.PI * 0.5);

  const nonIdxA = quadA.index ? quadA.toNonIndexed() : quadA.clone();
  const nonIdxB = quadB.index ? quadB.toNonIndexed() : quadB.clone();
  quadA.dispose();
  quadB.dispose();

  const posA = nonIdxA.attributes.position;
  const posB = nonIdxB.attributes.position;
  const total = posA.count + posB.count;
  const positions = new Float32Array(total * 3);
  const normals = new Float32Array(total * 3);

  const copyInto = (src: THREE.BufferGeometry, startVert: number) => {
    const p = src.attributes.position;
    const n = src.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const vi = startVert + i;
      positions[vi * 3 + 0] = p.getX(i);
      positions[vi * 3 + 1] = p.getY(i);
      positions[vi * 3 + 2] = p.getZ(i);
      if (n) {
        normals[vi * 3 + 0] = n.getX(i);
        normals[vi * 3 + 1] = n.getY(i);
        normals[vi * 3 + 2] = n.getZ(i);
      }
    }
  };

  copyInto(nonIdxA, 0);
  copyInto(nonIdxB, posA.count);
  nonIdxA.dispose();
  nonIdxB.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.computeBoundingSphere();
  return merged;
}

interface PlacedForageNode {
  node: ForageNodeDef;
  x: number;
  y: number;
  z: number;
  rotY: number;
  phase: number;
  glintHeight: number;
}

export function FinistereForageables() {
  const harvestedForageIds = useGameStore((s) => s.harvestedForageIds);

  const harvestedSet = useMemo(() => new Set(harvestedForageIds), [harvestedForageIds]);

  const placedNodes = useMemo<PlacedForageNode[]>(() => {
    return FORAGE_NODES.map((node) => {
      const pos = getForageNodePosition(node);
      const rotY = ((node.seed * 1.6180339) % 1) * Math.PI * 2;
      const phase = (node.seed % 37) * 0.17;
      const glintHeight =
        node.materialId === 'bruyere_crozon'
          ? 0.88
          : node.materialId === 'sel_iroise'
            ? 0.84
            : 0.78;
      return {
        node,
        x: pos.x,
        y: pos.y - 0.04,
        z: pos.z,
        rotY,
        phase,
        glintHeight,
      };
    });
  }, []);

  const assets = useMemo(() => {
    const geos: Record<ForageMaterialId, THREE.BufferGeometry> = {
      bruyere_crozon: buildHeatherGeometry(),
      tourbe_noire: buildPeatGeometry(),
      sel_iroise: buildSaltGeometry(),
      pommes_ker_ys: buildAppleBasketGeometry(),
    };

    const mats: Record<ForageMaterialId, THREE.MeshToonMaterial> = {
      bruyere_crozon: createBdToonMaterial('#ffffff', {
        vertexColors: true,
        hatch: true,
        hatchRepeat: 2,
        rimColor: '#c988be',
        rimStrength: 0.24,
        rimPower: 2.6,
      }),
      tourbe_noire: createBdToonMaterial('#ffffff', {
        vertexColors: true,
        hatch: true,
        hatchRepeat: 2,
        rimColor: '#6ca38b',
        rimStrength: 0.2,
        rimPower: 2.8,
      }),
      sel_iroise: createBdToonMaterial('#ffffff', {
        vertexColors: true,
        hatch: true,
        hatchRepeat: 2,
        emissive: '#3e6f86',
        emissiveIntensity: 0.22,
        rimColor: '#e2f4ff',
        rimStrength: 0.34,
        rimPower: 2.2,
      }),
      pommes_ker_ys: createBdToonMaterial('#ffffff', {
        vertexColors: true,
        hatch: true,
        hatchRepeat: 2,
        rimColor: '#ebb16d',
        rimStrength: 0.24,
        rimPower: 2.6,
      }),
    };

    const glintGeo = buildStarGlintGeometry();
    const glintMats: Record<ForageMaterialId, THREE.MeshBasicMaterial> = {
      bruyere_crozon: new THREE.MeshBasicMaterial({
        color: FORAGE_MATERIALS.bruyere_crozon.accentColor,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      tourbe_noire: new THREE.MeshBasicMaterial({
        color: '#6ec4a0',
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      sel_iroise: new THREE.MeshBasicMaterial({
        color: FORAGE_MATERIALS.sel_iroise.accentColor,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      pommes_ker_ys: new THREE.MeshBasicMaterial({
        color: FORAGE_MATERIALS.pommes_ker_ys.accentColor,
        transparent: true,
        opacity: 0.84,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    };

    // Shared global cached outline material (do NOT dispose in unmount cleanup)
    const outlineMat = createInkOutlineMaterial('#0b0f11');

    return { geos, mats, glintGeo, glintMats, outlineMat };
  }, []);

  useEffect(() => {
    return () => {
      assets.geos.bruyere_crozon.dispose();
      assets.geos.tourbe_noire.dispose();
      assets.geos.sel_iroise.dispose();
      assets.geos.pommes_ker_ys.dispose();
      assets.mats.bruyere_crozon.dispose();
      assets.mats.tourbe_noire.dispose();
      assets.mats.sel_iroise.dispose();
      assets.mats.pommes_ker_ys.dispose();
      assets.glintGeo.dispose();
      assets.glintMats.bruyere_crozon.dispose();
      assets.glintMats.tourbe_noire.dispose();
      assets.glintMats.sel_iroise.dispose();
      assets.glintMats.pommes_ker_ys.dispose();
    };
  }, [assets]);

  const groupRefs = useRef<(THREE.Group | null)[]>([]);
  const bodyRefs = useRef<(THREE.Group | null)[]>([]);
  const glintRefs = useRef<(THREE.Mesh | null)[]>([]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const store = useGameStore.getState();
    const isBoat = store.mode === 'BOAT';
    const px = isBoat ? runtimeState.boat.x : runtimeState.player.x;
    const pz = isBoat ? runtimeState.boat.z : runtimeState.player.z;

    for (let i = 0; i < placedNodes.length; i++) {
      const grp = groupRefs.current[i];
      if (!grp) continue;

      const item = placedNodes[i];
      const dx = item.x - px;
      const dz = item.z - pz;
      const distSq = dx * dx + dz * dz;

      if (distSq > CULL_DIST_SQ) {
        grp.visible = false;
        continue;
      }

      grp.visible = true;

      // Subtle Breton wind sway for organic flora clusters
      const bodyGrp = bodyRefs.current[i];
      if (bodyGrp && item.node.materialId === 'bruyere_crozon') {
        bodyGrp.rotation.z = Math.sin(t * 2.1 + item.phase) * 0.045;
      }

      // Gentle diegetic proximity glint when the player approaches
      const glint = glintRefs.current[i];
      if (glint) {
        if (distSq < GLINT_DIST_SQ) {
          const dist = Math.sqrt(distSq);
          const prox = clamp01(1 - (dist - 2.2) / (GLINT_DIST - 2.2));
          const pulse = 0.58 + 0.42 * Math.sin(t * 3.6 + item.phase * 2.3);
          const s = (0.35 + prox * 0.72) * pulse;
          glint.visible = true;
          glint.position.y = item.glintHeight + Math.sin(t * 2.4 + item.phase) * 0.07;
          glint.rotation.y = t * 1.45 + item.phase;
          glint.scale.set(s, s * 1.25, s);
        } else {
          glint.visible = false;
        }
      }
    }
  });

  return (
    <group name="FinistereForageables">
      {placedNodes.map((item, idx) => {
        if (harvestedSet.has(item.node.id)) return null;
        const matId = item.node.materialId;
        const geo = assets.geos[matId];
        const mat = assets.mats[matId];
        const glintMat = assets.glintMats[matId];
        const s = item.node.visualScale;

        return (
          <group
            key={item.node.id}
            ref={(el) => {
              groupRefs.current[idx] = el;
            }}
            position={[item.x, item.y, item.z]}
            rotation={[0, item.rotY, 0]}
            scale={[s, s, s]}
            visible={false}
          >
            <group
              ref={(el) => {
                bodyRefs.current[idx] = el;
              }}
            >
              <mesh geometry={geo} material={mat} castShadow receiveShadow />
              <mesh
                geometry={geo}
                material={assets.outlineMat}
                scale={[1.055, 1.055, 1.055]}
              />
            </group>

            <mesh
              ref={(el) => {
                glintRefs.current[idx] = el;
              }}
              geometry={assets.glintGeo}
              material={glintMat}
              position={[0, item.glintHeight, 0]}
              visible={false}
            />
          </group>
        );
      })}
    </group>
  );
}
