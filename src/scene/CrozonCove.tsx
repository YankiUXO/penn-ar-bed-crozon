import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import {
  PIERS,
  WATER_LEVEL,
  WORLD_LANDMARKS,
  getCoastProximity,
  getCreekCenterZ,
  getTerrainHeight,
  getWaveHeight,
  isInsideYeunBasin,
  type PierBox,
} from '../config/crozonWorld';
import {
  isInsideBraspartsChapel,
  isInsideChapel,
  isInsideTavern,
} from '../config/worldColliders';
import { runtimeState, useGameStore } from '../state/gameStore';
import {
  createBdToonMaterial,
  createBretonSeaShaderMaterial,
  createBretonSkyShaderMaterial,
  createCreekStreamShaderMaterial,
  createInkOutlineMaterial,
  createMistShaderMaterial,
} from '../engine/shaders/bdMaterials';
import { CrozonFloraAndRocks } from './CrozonFloraAndRocks';
import { CrozonCountryside } from './CrozonCountryside';
import { FinistereTerrain } from './FinistereTerrain';
import { FinistereLandmarks } from './FinistereLandmarks';
import { FinistereScatter } from './FinistereScatter';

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
 * Watertight non-uniform rectilinear Atlantic ocean grid centered on origin:
 * - Dense 2.0m cell spacing across [-100..+100] around the player/boat for crisp wave displacement
 * - Smoothly expands to ±1400m horizon in a single crack-free, non-overlapping draw call!
 */
function buildHorizonOceanGeometry(): THREE.BufferGeometry {
  const outerNeg = [-1400, -900, -560, -340, -210, -140];
  const outerPos = [140, 210, 340, 560, 900, 1400];
  const innerSegs = 100;
  const coords: number[] = [...outerNeg];
  for (let i = 0; i <= innerSegs; i++) {
    coords.push(-100 + (i / innerSegs) * 200);
  }
  coords.push(...outerPos);

  const n = coords.length;
  const positions = new Float32Array(n * n * 3);
  const uvs = new Float32Array(n * n * 2);
  const indices = new Uint16Array((n - 1) * (n - 1) * 6);

  for (let iz = 0; iz < n; iz++) {
    const z = coords[iz];
    const v = (z + 1400) / 2800;
    for (let ix = 0; ix < n; ix++) {
      const x = coords[ix];
      const u = (x + 1400) / 2800;
      const vi = iz * n + ix;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = 0;
      positions[vi * 3 + 2] = z;
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = v;
    }
  }

  let ii = 0;
  for (let iz = 0; iz < n - 1; iz++) {
    const r0 = iz * n;
    const r1 = (iz + 1) * n;
    for (let ix = 0; ix < n - 1; ix++) {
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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Pure-Three.js BufferGeometry merger (guards index before calling toNonIndexed to avoid warnings).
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
 * Multi-tiered jagged granite reef-gate sea-pillar builder (for OpenSeaGate twin beacon pillars).
 */
function buildReefGatePillarGeometry(radius: number, height: number, seed: number): THREE.BufferGeometry {
  const rng = createRng(seed * 137 + 19);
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

      const shelf = Math.floor(hNorm * 4.0) * 0.08 - hNorm * 0.12;
      const ridge =
        Math.sin(ang * 3 + subSeed * 3.1 + hNorm * 2.2) * 0.24 +
        Math.cos(ang * 5 - subSeed * 1.9) * 0.14;
      const sc = 1 + ridge + shelf;

      vx = vx * sc + hNorm * tiltX * h * 0.22;
      vz = vz * sc + hNorm * tiltZ * h * 0.22;
      if (hNorm > 0.88) {
        vy += vx * 0.12 - vz * 0.10 + Math.sin(ang * 2 + subSeed) * 0.3;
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

  parts.push(
    buildCragColumn(
      0,
      0,
      radius * 0.38,
      radius * 0.92,
      height,
      (rng() - 0.5) * 0.65,
      (rng() - 0.5) * 0.65,
      seed
    )
  );

  for (let s = 0; s < 4; s++) {
    const a = (s / 4) * Math.PI * 2 + rng() * 0.65;
    const dist = radius * (0.42 + rng() * 0.28);
    const shHeight = height * (0.32 + rng() * 0.42);
    const shRad = radius * (0.38 + rng() * 0.26);
    parts.push(
      buildCragColumn(
        Math.cos(a) * dist,
        Math.sin(a) * dist,
        shRad * 0.55,
        shRad * 1.08,
        shHeight,
        Math.cos(a) * 0.35,
        Math.sin(a) * 0.35,
        seed + s * 2.7
      )
    );
  }

  const merged = mergeBufferGeometries(parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/**
 * Weathered chiseled stone runes CanvasTexture for the Menhir.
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
    ctx.strokeStyle = 'rgba(79, 194, 184, 0.36)';
    ctx.lineWidth = 13;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawFn();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = '#84e8de';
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
 * Animated Flock of 7 Distant Dark Breton Ravens wheeling over the Chapel, Menhir & cliffs.
 */
const BretonRavens: React.FC = () => {
  const birdRefs = useRef<Array<THREE.Group | null>>([]);
  const wingLRefs = useRef<Array<THREE.Mesh | null>>([]);
  const wingRRefs = useRef<Array<THREE.Mesh | null>>([]);

  const { birds, ravenMat, bodyGeom, wingLGeom, wingRGeom } = useMemo(() => {
    const defs = [
      { cx: 20, cz: -18, rx: 14, rz: 11, y: 17.5, speed: 0.26, phase: 0.0, scale: 1.05, dir: 1 },
      { cx: 22, cz: -20, rx: 11, rz: 9, y: 19.2, speed: 0.30, phase: 2.1, scale: 0.92, dir: 1 },
      { cx: -21, cz: 7, rx: 15, rz: 12, y: 16.4, speed: 0.24, phase: 1.2, scale: 1.12, dir: -1 },
      { cx: -18, cz: 10, rx: 12, rz: 10, y: 18.8, speed: 0.28, phase: 3.8, scale: 0.96, dir: -1 },
      { cx: 2, cz: -14, rx: 22, rz: 16, y: 21.5, speed: 0.19, phase: 4.9, scale: 1.18, dir: 1 },
      { cx: -6, cz: -24, rx: 18, rz: 14, y: 23.0, speed: 0.21, phase: 0.7, scale: 1.0, dir: -1 },
      { cx: 12, cz: 2, rx: 16, rz: 13, y: 20.2, speed: 0.23, phase: 5.5, scale: 0.94, dir: 1 },
    ];

    const mat = new THREE.MeshBasicMaterial({
      color: '#12171b',
      side: THREE.DoubleSide,
      fog: true,
    });

    const bGeom = new THREE.ConeGeometry(0.11, 0.78, 5);
    bGeom.rotateX(Math.PI / 2);

    const buildWing = (side: -1 | 1) => {
      const shape = new THREE.Shape();
      shape.moveTo(0, 0.12);
      shape.lineTo(side * 0.56, 0.22);
      shape.lineTo(side * 1.08, -0.06);
      shape.lineTo(side * 0.62, -0.22);
      shape.lineTo(0, -0.14);
      shape.closePath();
      const g = new THREE.ShapeGeometry(shape);
      g.rotateX(-Math.PI / 2);
      return g;
    };

    return {
      birds: defs,
      ravenMat: mat,
      bodyGeom: bGeom,
      wingLGeom: buildWing(-1),
      wingRGeom: buildWing(1),
    };
  }, []);

  useEffect(() => {
    return () => {
      ravenMat.dispose();
      bodyGeom.dispose();
      wingLGeom.dispose();
      wingRGeom.dispose();
    };
  }, [ravenMat, bodyGeom, wingLGeom, wingRGeom]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    for (let i = 0; i < birds.length; i++) {
      const grp = birdRefs.current[i];
      if (!grp) continue;
      const b = birds[i];
      const ang = b.phase + t * b.speed * b.dir;
      const x = b.cx + Math.cos(ang) * b.rx;
      const z = b.cz + Math.sin(ang) * b.rz;
      const y = b.y + Math.sin(t * 0.65 + b.phase) * 1.15;

      const vx = -Math.sin(ang) * b.rx * b.dir;
      const vz = Math.cos(ang) * b.rz * b.dir;
      grp.position.set(x, y, z);
      grp.rotation.y = Math.atan2(vx, vz);
      grp.rotation.z = -0.26 * b.dir + Math.sin(t * 1.1 + b.phase) * 0.08;

      const glideGate = Math.sin(t * 0.55 + b.phase * 1.7) > -0.25 ? 1.0 : 0.18;
      const flap = Math.sin(t * 6.4 + b.phase * 2.3) * 0.52 * glideGate;
      const wL = wingLRefs.current[i];
      const wR = wingRRefs.current[i];
      if (wL) wL.rotation.z = -flap + 0.08;
      if (wR) wR.rotation.z = flap - 0.08;
    }
  });

  return (
    <group>
      {birds.map((b, idx) => (
        <group
          key={idx}
          ref={(el) => {
            birdRefs.current[idx] = el;
          }}
          scale={b.scale}
        >
          <mesh geometry={bodyGeom} material={ravenMat} />
          <mesh
            ref={(el) => {
              wingLRefs.current[idx] = el;
            }}
            geometry={wingLGeom}
            material={ravenMat}
          />
          <mesh
            ref={(el) => {
              wingRRefs.current[idx] = el;
            }}
            geometry={wingRGeom}
            material={ravenMat}
          />
        </group>
      ))}
    </group>
  );
};

/**
 * Atmospheric Cloudbreak Light Shafts (Volumetric God-Rays) brightening dramatically during 'storm_break'.
 */
const CloudbreakLightShafts: React.FC<{
  stormBreakRef: React.MutableRefObject<number>;
  squallRef: React.MutableRefObject<number>;
}> = ({ stormBreakRef, squallRef }) => {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const shaftMat = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0.085 },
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
        uniform float uIntensity;
        uniform vec3 uColor;
        varying vec2 vUv;

        void main() {
          float horiz = sin(vUv.x * 3.14159265);
          horiz = pow(max(horiz, 0.0), 2.4);
          float vert = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.22, 1.0, vUv.y));
          float shimmer = 0.78 + 0.22 * sin(vUv.x * 11.0 + uTime * 0.45 + vUv.y * 3.0);
          float alpha = horiz * vert * shimmer * uIntensity;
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
      const brk = stormBreakRef.current;
      const sql = squallRef.current;
      matRef.current.uniforms.uIntensity.value = 0.085 * (1.0 - sql * 0.72) + brk * 0.135;
      matRef.current.uniforms.uColor.value.setRGB(
        0.78 + brk * 0.17,
        0.80 + brk * 0.12,
        0.72 + brk * 0.03
      );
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
    { pos: [-2, 22, -70], rot: [0.04, 0.08, -0.26], size: [22, 48] },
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
 * Haunting Distant Drowned Spires of Ys Vista (z ~ -76 beyond the Open Sea Gate):
 * Sunken broken Gothic cathedral spires, crooked flanking bell-towers, crumbling submerged
 * seawall ramparts & stone arches rising from the misty northern Atlantic swells,
 * dramatically backlit by pale silver-gold shafts during 'storm_break' & beacon cutscene!
 */
const DrownedSpiresOfYs: React.FC<{ stormBreakRef: React.MutableRefObject<number> }> = ({
  stormBreakRef,
}) => {
  const backlightMatRef = useRef<THREE.ShaderMaterial>(null);

  const mats = useMemo(
    () => ({
      spireStone: createBdToonMaterial('#354148', { textureKind: 'masonry', textureRepeat: [2, 4] }),
      darkStone: createBdToonMaterial('#253036', { textureKind: 'granite', textureRepeat: 2 }),
      cyanWindow: createBdToonMaterial('#6be3d8', {
        emissive: '#4fc2b8',
        emissiveIntensity: 1.9,
      }),
      backlightMat: new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color('#dfd8bc') },
          uOpacity: { value: 0.12 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vWorldPos;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vNormalW = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vWorldPos;
          void main() {
            vec2 centered = (vUv - 0.5) * 2.0;
            float dist = length(centered * vec2(0.95, 1.05));
            float radial = 1.0 - smoothstep(0.08, 0.96, dist);
            radial = radial * radial;
            vec3 V = normalize(cameraPosition - vWorldPos);
            float facing = smoothstep(0.14, 0.58, abs(dot(normalize(vNormalW), V)));
            float camDist = length(cameraPosition - vWorldPos);
            float farFade = 1.0 - smoothstep(140.0, 290.0, camDist);
            float alpha = radial * facing * farFade * uOpacity;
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
        fog: false,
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
    if (backlightMatRef.current) {
      const brk = stormBreakRef.current;
      const pulse = 0.92 + Math.sin(clock.elapsedTime * 0.9) * 0.08;
      backlightMatRef.current.uniforms.uOpacity.value = (0.04 + brk * 0.24) * pulse;
    }
  });

  return (
    <group position={[-2.0, -0.8, -76.0]}>
      {/* Dramatic pale silver-gold backlighting halo behind the sunken cathedral spires during storm_break */}
      <mesh position={[0, 18.0, -6.5]} renderOrder={-2}>
        <planeGeometry args={[52, 34]} />
        <primitive object={mats.backlightMat} ref={backlightMatRef} attach="material" />
      </mesh>

      {/* Central Colossal Broken Gothic Cathedral Spire of Ys (~27m tall) */}
      <group position={[0, 0, 0]}>
        {/* Submerged nave & flying buttresses */}
        <mesh position={[0, 5.5, 0]} material={mats.darkStone}>
          <boxGeometry args={[9.5, 13.0, 6.2]} />
        </mesh>
        {[-5.8, 5.8].map((bx, i) => (
          <mesh key={i} position={[bx, 4.5, 0.4]} rotation={[0, 0, i === 0 ? -0.32 : 0.32]} material={mats.spireStone}>
            <boxGeometry args={[1.6, 10.5, 3.8]} />
          </mesh>
        ))}
        {/* Main Gothic belfry tower */}
        <mesh position={[0, 14.2, 0]} material={mats.spireStone}>
          <boxGeometry args={[5.8, 12.5, 5.4]} />
        </mesh>
        {/* Jagged shattered spire crown */}
        <mesh position={[0, 23.8, 0]} rotation={[0.04, Math.PI / 4, -0.05]} material={mats.spireStone}>
          <coneGeometry args={[3.9, 10.2, 4]} />
        </mesh>
        {/* Faint ghostly drowned rose-window glow */}
        <mesh position={[0, 14.5, 2.75]} material={mats.cyanWindow}>
          <circleGeometry args={[1.25, 12]} />
        </mesh>
        <mesh position={[0, 9.2, 3.15]} material={mats.cyanWindow}>
          <planeGeometry args={[0.95, 2.8]} />
        </mesh>
      </group>

      {/* Crooked Left Flanking Gothic Bell-Tower leaning into the Atlantic swells */}
      <group position={[-13.5, 0, 4.2]} rotation={[0.05, 0.25, 0.11]}>
        <mesh position={[0, 6.5, 0]} material={mats.darkStone}>
          <boxGeometry args={[4.4, 14.0, 4.4]} />
        </mesh>
        <mesh position={[0, 15.8, 0]} rotation={[0, Math.PI / 4, 0]} material={mats.spireStone}>
          <coneGeometry args={[3.1, 6.8, 4]} />
        </mesh>
        <mesh position={[0, 10.2, 2.25]} material={mats.cyanWindow}>
          <planeGeometry args={[0.65, 2.2]} />
        </mesh>
      </group>

      {/* Crooked Right Flanking Bell-Tower */}
      <group position={[12.8, 0, 2.8]} rotation={[-0.04, -0.22, -0.09]}>
        <mesh position={[0, 5.8, 0]} material={mats.darkStone}>
          <boxGeometry args={[4.0, 12.5, 4.0]} />
        </mesh>
        <mesh position={[0, 13.8, 0]} rotation={[0, Math.PI / 4, 0]} material={mats.spireStone}>
          <coneGeometry args={[2.8, 5.6, 4]} />
        </mesh>
      </group>

      {/* Sunken Crumbled Seawall Ramparts & Broken Stone Arches piercing the waves */}
      {[
        [-8.2, 2.6, 4.8, 5.4, 5.2, 1.8, 0.14],
        [7.4, 2.2, 4.2, 5.0, 4.6, 1.8, -0.18],
        [-19.2, 1.8, 7.5, 4.2, 4.0, 1.6, 0.35],
        [18.6, 2.0, 6.4, 4.4, 4.2, 1.6, -0.30],
      ].map(([ax, ay, az, aw, ah, ad, ry], idx) => (
        <group key={idx} position={[ax, ay, az]} rotation={[0, ry, 0]}>
          <mesh position={[-aw * 0.35, 0, 0]} material={mats.darkStone}>
            <boxGeometry args={[aw * 0.28, ah, ad]} />
          </mesh>
          <mesh position={[aw * 0.35, -0.4, 0]} material={mats.darkStone}>
            <boxGeometry args={[aw * 0.28, ah * 0.85, ad]} />
          </mesh>
          <mesh position={[0, ah * 0.42, 0]} rotation={[0, 0, idx % 2 === 0 ? 0.08 : -0.1]} material={mats.spireStone}>
            <boxGeometry args={[aw * 0.96, 1.15, ad * 0.95]} />
          </mesh>
        </group>
      ))}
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
  const isEastTip = Math.abs(tipPos.x - pier.maxX) <= Math.abs(tipPos.x - pier.minX);

  const { planks, pilings, bollardPos, lanternPostPos } = useMemo(() => {
    const seed =
      pier.id === 'boarding' ? 17 : pier.id === 'chapel' ? 43 : pier.id === 'penhir' ? 71 : 97;
    const rng = createRng(seed);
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
        const isTip = (isEastTip && i === pilingCols - 1) || (!isEastTip && i === 0);
        pilingArr.push({
          x: px,
          z: pz,
          topY: pier.deckY + (isTip ? 0.65 : 0.28 + rng() * 0.18),
        });
      }
    }

    const tipX = isEastTip ? pier.maxX - 0.25 : pier.minX + 0.25;
    const bPos: [number, number, number] = [tipX, pier.deckY, pier.maxZ - 0.32];
    const lPos: [number, number, number] = [
      tipX,
      pier.deckY,
      isEastTip ? pier.minZ + 0.25 : pier.minZ + 0.28,
    ];

    return { planks: plankArr, pilings: pilingArr, bollardPos: bPos, lanternPostPos: lPos };
  }, [pier, lengthX, widthZ, centerZ, isEastTip]);

  useFrame(({ clock }) => {
    if (lanternLightRef.current) {
      const t = clock.elapsedTime;
      const offset =
        pier.id === 'boarding' ? 0 : pier.id === 'chapel' ? 2.3 : pier.id === 'penhir' ? 4.1 : 5.9;
      lanternLightRef.current.intensity =
        9.6 + Math.sin(t * 6.5 + offset) * 0.9 + Math.sin(t * 13.0) * 0.4;
    }
  });

  const armDir = isEastTip ? 0.38 : -0.38;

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
        <group position={[isEastTip ? -0.45 : 0.45, 0.05, -0.15]}>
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
          rotation={[0, 0, isEastTip ? 0.12 : -0.12]}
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
      const facetedMenhir = g.index ? g.toNonIndexed() : g.clone();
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

    const idlePulse = 0.78 + Math.sin(t * 1.8) * 0.18;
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
          emissiveIntensity={0.82}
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
 * Enterable Candlelit Ruined 14th-Century Breton Chapel Nave at WORLD_LANDMARKS.chapelCenter (V6):
 * Hollow 4-wall coursed-masonry stone nave with open arched porch doorway, mossy flagstone floor,
 * exposed collapsed oak roof trusses, slanted storm-skylight shaft pouring onto a sculpted mossy
 * Breton granite Altar flanked by 6 flickering beeswax candles, dynamic doorway light spill,
 * and the floating antique-gold `Médaillon de Sainte-Marine` relic!
 */
const RuinedChapel: React.FC<{
  outlineMat: THREE.MeshBasicMaterial;
}> = ({ outlineMat }) => {
  const relics = useGameStore((s) => s.relics);
  const hasMedaillon = relics.includes('medaillon_sainte_marine');

  const porchLightRef = useRef<THREE.PointLight>(null);
  const altarLightRef = useRef<THREE.PointLight>(null);
  const windowMatRef = useRef<THREE.MeshToonMaterial>(null);
  const relicGroupRef = useRef<THREE.Group>(null);
  const relicRingRef = useRef<THREE.Mesh>(null);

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
        textureRepeat: [2.2, 1.5],
        rimColor: '#909b9c',
        rimStrength: 0.14,
      }),
      frontWallStone: createBdToonMaterial('#828986', {
        textureKind: 'masonry',
        textureRepeat: [0.7, 1.5],
        rimColor: '#909b9c',
        rimStrength: 0.14,
      }),
      lintelWallStone: createBdToonMaterial('#828986', {
        textureKind: 'masonry',
        textureRepeat: [0.85, 0.5],
        rimColor: '#909b9c',
        rimStrength: 0.14,
      }),
      darkStone: createBdToonMaterial('#5f6769', {
        textureKind: 'masonry',
        textureRepeat: [1.5, 1.2],
      }),
      detailStone: createBdToonMaterial('#7d8582', {
        textureKind: 'granite',
        textureRepeat: 1,
        rimColor: '#96a09e',
        rimStrength: 0.14,
      }),
      darkDetailStone: createBdToonMaterial('#586062', {
        textureKind: 'granite',
        textureRepeat: 1,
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
      altarCloth: createBdToonMaterial('#582a2a', {
        textureKind: 'hatch',
        textureRepeat: 2,
      }),
      candleWax: createBdToonMaterial('#d9cfb4'),
      candleFlame: createBdToonMaterial('#ffd172', {
        emissive: '#f59e2d',
        emissiveIntensity: 3.0,
      }),
      relicGold: createBdToonMaterial('#f5c85c', {
        emissive: '#e8a235',
        emissiveIntensity: 2.2,
      }),
      windowGlow: createBdToonMaterial('#eaa74b', {
        emissive: '#e89635',
        emissiveIntensity: 1.65,
      }),
      doorSpill: new THREE.MeshBasicMaterial({
        color: '#f2a944',
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      roofShaft: new THREE.MeshBasicMaterial({
        color: '#b8c4c2',
        transparent: true,
        opacity: 0.11,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    }),
    []
  );

  const { gableGeom, archCapGeom, doorSpillTex } = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(-2.35, 0);
    shape.lineTo(2.35, 0);
    shape.lineTo(0, 2.35);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.44, bevelEnabled: false });
    g.translate(0, 0, -0.22);
    const uvAttr = g.attributes.uv;
    if (uvAttr) {
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(i, uvAttr.getX(i) / 4.7 + 0.5, uvAttr.getY(i) / 3.4);
      }
      uvAttr.needsUpdate = true;
    }

    const arch = new THREE.Shape();
    arch.moveTo(-0.34, 0);
    arch.quadraticCurveTo(-0.32, 0.36, 0, 0.52);
    arch.quadraticCurveTo(0.32, 0.36, 0.34, 0);
    arch.closePath();
    const aGeom = new THREE.ExtrudeGeometry(arch, { depth: 0.16, bevelEnabled: false });
    aGeom.translate(0, 0, -0.08);

    let spillTex: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const cv = document.createElement('canvas');
      cv.width = 128;
      cv.height = 128;
      const ctx = cv.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, 128, 128);
        const grad = ctx.createRadialGradient(64, 18, 4, 64, 48, 60);
        grad.addColorStop(0.0, 'rgba(255, 198, 98, 1.0)');
        grad.addColorStop(0.45, 'rgba(218, 138, 48, 0.45)');
        grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 128, 128);
      }
      spillTex = new THREE.CanvasTexture(cv);
      spillTex.colorSpace = THREE.SRGBColorSpace;
      spillTex.needsUpdate = true;
    }

    return { gableGeom: g, archCapGeom: aGeom, doorSpillTex: spillTex };
  }, []);

  useEffect(() => {
    if (doorSpillTex) {
      mats.doorSpill.map = doorSpillTex;
      mats.doorSpill.color.set('#ffffff');
      mats.doorSpill.opacity = 0.36;
      mats.doorSpill.needsUpdate = true;
    }
  }, [doorSpillTex, mats]);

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
      doorSpillTex?.dispose();
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [gableGeom, archCapGeom, doorSpillTex, mats]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const flicker = Math.sin(t * 4.9) * 1.4 + Math.cos(t * 9.7) * 0.55;
    if (porchLightRef.current) {
      porchLightRef.current.intensity = 12.8 + flicker;
    }
    if (altarLightRef.current) {
      altarLightRef.current.intensity = 11.5 + Math.sin(t * 6.2 + 0.8) * 1.3 + Math.cos(t * 11.4) * 0.5;
    }
    if (windowMatRef.current) {
      windowMatRef.current.emissiveIntensity = 1.6 + Math.sin(t * 5.6 + 1.1) * 0.22;
    }
    if (relicGroupRef.current && !hasMedaillon) {
      relicGroupRef.current.position.y = 1.42 + Math.sin(t * 2.4) * 0.08;
      relicGroupRef.current.rotation.y = t * 1.35;
    }
    if (relicRingRef.current && !hasMedaillon) {
      relicRingRef.current.rotation.z = -t * 0.9;
    }
  });

  // 6 flickering beeswax candles arrayed along the mossy Breton granite altar
  const altarCandles: Array<[number, number, number]> = [
    [-0.78, 0.28, 0.22],
    [-0.58, 0.20, -0.18],
    [-0.42, 0.34, 0.14],
    [0.44, 0.32, 0.16],
    [0.62, 0.22, -0.16],
    [0.78, 0.26, 0.20],
  ];

  return (
    <group>
      <group
        position={[WORLD_LANDMARKS.chapelCenter.x, chapelY - 0.14, WORLD_LANDMARKS.chapelCenter.z]}
        rotation={[0, facingYaw, 0]}
      >
        {/* Continuous mossy flagstone sanctuary floor & front porch terrace */}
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

        {/* Warm candlelight light-bar spilling dynamically out the open doorway onto the wet porch flagstones */}
        <mesh position={[0, 0.17, 4.4]} rotation={[-Math.PI / 2, 0, 0]} material={mats.doorSpill}>
          <planeGeometry args={[1.95, 3.2]} />
        </mesh>

        {/* Stone plinth foundation + molded projecting granite water-table course */}
        <mesh position={[0, -0.35, 0]} material={mats.darkDetailStone} receiveShadow>
          <boxGeometry args={[5.2, 1.1, 7.3]} />
        </mesh>
        <mesh position={[0, 0.24, 0]} material={mats.darkDetailStone} castShadow receiveShadow>
          <boxGeometry args={[4.76, 0.28, 6.86]} />
        </mesh>
        <mesh position={[0, 0.42, 0]} material={mats.detailStone} castShadow receiveShadow>
          <boxGeometry args={[4.64, 0.11, 6.74]} />
        </mesh>

        {/* Staggered alternating corner stone quoins on all 4 nave corners */}
        {[-1, 1].map((sx) =>
          [-1, 1].map((sz) => (
            <group key={`q_${sx}_${sz}`} position={[sx * 2.18, 0, sz * 3.22]}>
              {[0, 1, 2, 3, 4, 5, 6].map((qi) => {
                const isWideX = qi % 2 === 0;
                return (
                  <mesh
                    key={qi}
                    position={[
                      sx * (isWideX ? -0.06 : 0.02),
                      0.58 + qi * 0.42,
                      sz * (isWideX ? 0.02 : -0.06),
                    ]}
                    material={qi % 2 === 0 ? mats.darkDetailStone : mats.detailStone}
                    castShadow
                    receiveShadow
                  >
                    <boxGeometry args={[isWideX ? 0.48 : 0.30, 0.39, isWideX ? 0.30 : 0.48]} />
                  </mesh>
                );
              })}
            </group>
          ))
        )}

        {/* HOLLOW ENTERABLE NAVE WALLS (Left, Right, Back Apse, and Split Open-Doorway Front Wall!) */}
        {/* Left & Right stone nave walls */}
        <mesh position={[-2.04, 1.7, 0]} material={mats.stone} castShadow receiveShadow>
          <boxGeometry args={[0.42, 3.4, 6.6]} />
        </mesh>
        <mesh position={[2.04, 1.7, 0]} material={mats.stone} castShadow receiveShadow>
          <boxGeometry args={[0.42, 3.4, 6.6]} />
        </mesh>
        {/* Back sanctuary apse wall */}
        <mesh position={[0, 1.7, -3.09]} material={mats.stone} castShadow receiveShadow>
          <boxGeometry args={[4.5, 3.4, 0.42]} />
        </mesh>
        {/* Split front wall framing the open 1.7m x 2.3m arched sanctuary doorway */}
        <mesh position={[-1.55, 1.7, 3.09]} material={mats.frontWallStone} castShadow receiveShadow>
          <boxGeometry args={[1.4, 3.4, 0.42]} />
        </mesh>
        <mesh position={[1.55, 1.7, 3.09]} material={mats.frontWallStone} castShadow receiveShadow>
          <boxGeometry args={[1.4, 3.4, 0.42]} />
        </mesh>
        <mesh position={[0, 2.86, 3.09]} material={mats.lintelWallStone} castShadow receiveShadow>
          <boxGeometry args={[1.7, 1.08, 0.42]} />
        </mesh>

        {/* Recessed interior wall candle alcoves on left & right stone nave walls */}
        {[-1, 1].map((side) => (
          <group key={side} position={[side * 1.76, 1.45, 0.6]}>
            <mesh material={mats.darkStone}>
              <boxGeometry args={[0.24, 0.1, 0.56]} />
            </mesh>
            <mesh position={[0, 0.14, 0]} material={mats.candleWax}>
              <cylinderGeometry args={[0.04, 0.045, 0.2, 7]} />
            </mesh>
            <mesh position={[0, 0.28, 0]} material={mats.candleFlame}>
              <coneGeometry args={[0.032, 0.09, 5]} />
            </mesh>
          </group>
        ))}

        {/* INTERIOR MOSSY BRETON GRANITE ALTAR (aligned cleanly with WORLD_LANDMARKS.chapelAltar!) */}
        <group position={[0, 0.16, -1.25]}>
          {/* Stepped mossy granite dais */}
          <mesh position={[0, 0.08, 0]} material={mats.mossFlagstone} receiveShadow castShadow>
            <boxGeometry args={[2.55, 0.16, 1.55]} />
          </mesh>
          {/* Carved granite altar base & beveled mensa slab */}
          <mesh position={[0, 0.54, 0]} material={mats.darkStone} castShadow receiveShadow>
            <boxGeometry args={[1.76, 0.78, 0.86]} />
          </mesh>
          <mesh position={[0, 0.96, 0]} material={mats.stone} castShadow receiveShadow>
            <boxGeometry args={[2.02, 0.14, 1.04]} />
          </mesh>
          {/* Draped weathered crimson-slate Breton altar cloth */}
          <mesh position={[0, 0.78, 0.44]} material={mats.altarCloth}>
            <boxGeometry args={[0.88, 0.48, 0.06]} />
          </mesh>
          <mesh position={[0, 1.035, 0]} material={mats.altarCloth}>
            <boxGeometry args={[0.92, 0.025, 0.98]} />
          </mesh>

          {/* 6 Flickering Beeswax Sanctuary Candles flanking the Relic */}
          {altarCandles.map(([cx, ch, cz], idx) => (
            <group key={idx} position={[cx, 1.03 + ch * 0.5, cz]}>
              <mesh material={mats.candleWax}>
                <cylinderGeometry args={[0.034, 0.042, ch, 7]} />
              </mesh>
              <mesh position={[0, ch * 0.5 + 0.045, 0]} material={mats.candleFlame}>
                <coneGeometry args={[0.028, 0.085, 5]} />
              </mesh>
            </group>
          ))}

          {/* Floating Glowing Antique-Gold Relic: Médaillon de Sainte-Marine (hidden once collected!) */}
          {!hasMedaillon && (
            <group ref={relicGroupRef} position={[0, 1.42, 0]}>
              <mesh material={mats.relicGold} castShadow>
                <torusGeometry args={[0.16, 0.032, 8, 20]} />
              </mesh>
              <mesh material={mats.relicGold}>
                <octahedronGeometry args={[0.09, 0]} />
              </mesh>
              <mesh ref={relicRingRef} rotation={[Math.PI / 2, 0, 0]}>
                <ringGeometry args={[0.24, 0.28, 20]} />
                <meshBasicMaterial
                  color="#ffd26a"
                  transparent
                  opacity={0.78}
                  side={THREE.DoubleSide}
                  depthWrite={false}
                  blending={THREE.AdditiveBlending}
                />
              </mesh>
            </group>
          )}

          {/* Warm flickering candlelit interior sanctuary light */}
          <pointLight
            ref={altarLightRef}
            position={[0, 1.65, 0.45]}
            color="#f5a23a"
            intensity={11.5}
            distance={18}
            decay={1.65}
          />
        </group>

        {/* Slanted pale storm skylight shaft falling through the broken rear roof right onto the altar! */}
        <mesh position={[-0.35, 2.5, -1.35]} rotation={[0.14, 0.35, 0.38]} material={mats.roofShaft} renderOrder={5}>
          <coneGeometry args={[1.45, 4.6, 10, 1, true]} />
        </mesh>

        {/* Interior exposed oak roof trusses & weathered iron tie-rods */}
        {[-1.8, 0.2, 2.0].map((tz, i) => (
          <group key={i} position={[0, 3.22, tz]}>
            <mesh material={mats.timber} castShadow>
              <boxGeometry args={[4.1, 0.18, 0.18]} />
            </mesh>
            {/* Wrought-iron tension tie-rod & end anchor plates */}
            <mesh position={[0, -0.14, 0]} material={mats.iron}>
              <boxGeometry args={[3.95, 0.032, 0.032]} />
            </mesh>
            {/* Diagonal knee braces */}
            <mesh position={[-1.62, -0.28, 0]} rotation={[0, 0, -0.78]} material={mats.timber}>
              <boxGeometry args={[0.72, 0.11, 0.12]} />
            </mesh>
            <mesh position={[1.62, -0.28, 0]} rotation={[0, 0, 0.78]} material={mats.timber}>
              <boxGeometry args={[0.72, 0.11, 0.12]} />
            </mesh>
            {/* King-post & pitched collar truss rafters */}
            <mesh position={[0, 1.05, 0]} material={mats.timber}>
              <boxGeometry args={[0.14, 2.05, 0.14]} />
            </mesh>
            <mesh position={[-0.95, 0.96, 0]} rotation={[0, 0, Math.PI / 4]} material={mats.timber}>
              <boxGeometry args={[2.68, 0.14, 0.14]} />
            </mesh>
            <mesh position={[0.95, 0.96, 0]} rotation={[0, 0, -Math.PI / 4]} material={mats.timber}>
              <boxGeometry args={[2.68, 0.14, 0.14]} />
            </mesh>
          </group>
        ))}

        {/* Exterior stone cornices with mossy ledges, gables, 2-tier battered buttresses, lancet windows, slate roof & bell-gable */}
        {[-1, 1].map((side) => (
          <group key={side}>
            <mesh position={[side * 2.34, 3.36, 0]} material={mats.darkStone} castShadow>
              <boxGeometry args={[0.32, 0.24, 6.9]} />
            </mesh>
            <mesh position={[side * 2.38, 3.50, 0]} material={mats.mossFlagstone} receiveShadow>
              <boxGeometry args={[0.36, 0.08, 6.86]} />
            </mesh>
          </group>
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

        {/* Deeper 2-tier battered stone buttresses with sloped granite weathering caps (matching cove-boat.jpeg) */}
        {[-2.2, 0, 2.2].map((bz, idx) => (
          <React.Fragment key={idx}>
            {[-1, 1].map((side) => (
              <group key={side} position={[side * 2.48, 0, bz]}>
                {/* Wide battered lower tier */}
                <mesh
                  position={[side * 0.08, 0.92, 0]}
                  rotation={[0, 0, side * 0.07]}
                  material={mats.darkDetailStone}
                  castShadow
                  receiveShadow
                >
                  <boxGeometry args={[0.84, 1.88, 0.72]} />
                </mesh>
                {/* Sloped granite lower drip cap */}
                <mesh
                  position={[side * 0.14, 1.88, 0]}
                  rotation={[0, 0, -side * 0.42]}
                  material={mats.mossFlagstone}
                  castShadow
                >
                  <boxGeometry args={[0.62, 0.15, 0.78]} />
                </mesh>
                {/* Narrower upper buttress tier */}
                <mesh
                  position={[-side * 0.04, 2.44, 0]}
                  rotation={[0, 0, side * 0.04]}
                  material={mats.detailStone}
                  castShadow
                  receiveShadow
                >
                  <boxGeometry args={[0.52, 1.18, 0.56]} />
                </mesh>
                {/* Sloped granite upper weathering cap */}
                <mesh
                  position={[side * 0.02, 3.04, 0]}
                  rotation={[0, 0, -side * 0.46]}
                  material={mats.mossFlagstone}
                  castShadow
                >
                  <boxGeometry args={[0.58, 0.14, 0.62]} />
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
                <mesh position={[0, -0.05, 0]} material={mats.darkDetailStone}>
                  <boxGeometry args={[0.74, 1.38, 0.16]} />
                </mesh>
                <mesh position={[0, -0.78, 0.04]} material={mats.darkDetailStone}>
                  <boxGeometry args={[0.86, 0.14, 0.24]} />
                </mesh>
                <mesh position={[0, 0.62, 0]} geometry={archCapGeom} material={mats.darkDetailStone} />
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
            <mesh key={si} position={[sx, 0.13, 0]} material={mats.darkDetailStone}>
              <boxGeometry args={[0.22, 0.05, 6.96]} />
            </mesh>
          ))}
        </group>

        <group position={[-1.28, 4.46, 1.25]} rotation={[0, 0, Math.PI / 4]}>
          <mesh material={mats.slateRoof} castShadow receiveShadow>
            <boxGeometry args={[3.58, 0.22, 4.45]} />
          </mesh>
          {[-1.1, -0.35, 0.4, 1.15].map((sx, si) => (
            <mesh key={si} position={[sx, 0.13, 0]} material={mats.darkDetailStone}>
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

        {/* Breton Bell-Gable (Clocher-Mur) */}
        <group position={[0, 5.7, 3.12]}>
          <mesh position={[0, 0.06, 0]} material={mats.darkDetailStone} castShadow>
            <boxGeometry args={[1.95, 0.24, 0.68]} />
          </mesh>
          <mesh position={[-0.64, 0.92, 0]} material={mats.detailStone} castShadow>
            <boxGeometry args={[0.44, 1.85, 0.58]} />
          </mesh>
          <mesh position={[0.64, 0.92, 0]} material={mats.detailStone} castShadow>
            <boxGeometry args={[0.44, 1.85, 0.58]} />
          </mesh>
          <mesh position={[0, 1.92, 0]} material={mats.darkDetailStone} castShadow>
            <boxGeometry args={[1.92, 0.34, 0.68]} />
          </mesh>
          <mesh position={[0, 2.58, 0]} rotation={[0, Math.PI / 4, 0]} material={mats.detailStone} castShadow>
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

        {/* Open Arched Front Entrance Porch with true 7-stone radial voussoir arch + carved keystone */}
        <group position={[0, 0, 3.76]}>
          {/* Left & right porch jamb piers + projecting granite impost blocks & plinth bases */}
          {[-1, 1].map((side) => (
            <group key={side} position={[side * 1.08, 0, 0]}>
              <mesh position={[0, 0.24, 0]} material={mats.darkDetailStone} castShadow receiveShadow>
                <boxGeometry args={[0.62, 0.36, 1.32]} />
              </mesh>
              <mesh position={[0, 1.02, 0]} material={mats.detailStone} castShadow receiveShadow>
                <boxGeometry args={[0.48, 1.48, 1.18]} />
              </mesh>
              <mesh position={[0, 1.62, 0.02]} material={mats.darkDetailStone} castShadow>
                <boxGeometry args={[0.60, 0.16, 1.28]} />
              </mesh>
              <mesh position={[0, 2.08, 0]} material={mats.detailStone} castShadow>
                <boxGeometry args={[0.48, 0.82, 1.18]} />
              </mesh>
            </group>
          ))}
          {/* Steep slate porch roof + ridge cap */}
          <mesh position={[-0.64, 2.86, 0.04]} rotation={[0, 0, Math.PI / 4.2]} material={mats.slateRoof} castShadow>
            <boxGeometry args={[1.82, 0.19, 1.56]} />
          </mesh>
          <mesh position={[0.64, 2.86, 0.04]} rotation={[0, 0, -Math.PI / 4.2]} material={mats.slateRoof} castShadow>
            <boxGeometry args={[1.82, 0.19, 1.56]} />
          </mesh>
          <mesh position={[0, 3.44, 0.04]} material={mats.darkDetailStone} castShadow>
            <boxGeometry args={[0.24, 0.18, 1.62]} />
          </mesh>
          {/* 7-stone radial granite voussoir arch + proud carved keystone (centered at y = 1.60, innerR = 0.84) */}
          <group position={[0, 1.60, 0.42]}>
            {[0, 1, 2, 3, 4, 5, 6].map((vi) => {
              const ang = 0.24 + (vi / 6) * (Math.PI - 0.48);
              const isKeystone = vi === 3;
              const radH = isKeystone ? 0.50 : 0.34;
              const centerR = 0.84 + radH * 0.5;
              const tangW = isKeystone ? 0.38 : 0.35;
              const depthZ = isKeystone ? 0.46 : 0.38;
              return (
                <group
                  key={vi}
                  position={[Math.cos(ang) * centerR, Math.sin(ang) * centerR, isKeystone ? 0.04 : 0]}
                  rotation={[0, 0, ang - Math.PI * 0.5]}
                >
                  <mesh
                    material={isKeystone ? mats.detailStone : vi % 2 === 0 ? mats.darkDetailStone : mats.detailStone}
                    castShadow
                    receiveShadow
                  >
                    <boxGeometry args={[tangW, radH, depthZ]} />
                  </mesh>
                  {isKeystone && (
                    <mesh
                      material={outlineMat}
                      scale={[1.05, 1.05, 1.06]}
                    >
                      <boxGeometry args={[tangW, radH, depthZ]} />
                    </mesh>
                  )}
                </group>
              );
            })}
          </group>
          <pointLight
            ref={porchLightRef}
            position={[0, 2.0, 0.85]}
            color="#e89635"
            intensity={12.8}
            distance={24}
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
 * Authentic Medieval Open Sea Gate (Passe du Large) at WORLD_LANDMARKS.openSeaGate.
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

  const {
    leftPillarGeom,
    rightPillarGeom,
    pillarMat,
    lockMistMatA,
    lockMistMatB,
    woodMat,
    ironMat,
    flameMat,
    goldLanternMat,
  } = useMemo(() => {
    const leftG = buildReefGatePillarGeometry(2.35, 8.4, 13.4);
    const rightG = buildReefGatePillarGeometry(2.45, 8.8, 19.7);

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
        emissiveIntensity: 3.4,
      }),
      goldLanternMat: createBdToonMaterial('#f5b456', {
        emissive: '#e89635',
        emissiveIntensity: 2.5,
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
          const s = 0.96 + Math.sin(t * 9.5 + i * 2.1) * 0.22 + Math.cos(t * 15.2 + i) * 0.09;
          fl.scale.set(1.12, s * 1.65, 1.12);
          fl.rotation.y = t * 2.2 + i;
        }
        const lt = brazierLightsRef.current[i];
        if (lt) {
          lt.intensity = 22.0 + Math.sin(t * 8.4 + i * 1.9) * 3.0;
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
      {pillars.map((pl, idx) => (
        <group key={idx} position={[pl.x, 0, -38.4]}>
          <mesh geometry={pl.geom} material={pillarMat} castShadow receiveShadow />
          <mesh geometry={pl.geom} material={outlineMat} scale={[1.015, 1.008, 1.015]} />

          <group position={[0, pl.h + 0.1, 0]}>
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
            <mesh position={[0, 1.15, 0]} material={ironMat} castShadow>
              <cylinderGeometry args={[0.72, 0.44, 0.55, 8]} />
            </mesh>
            <mesh position={[0, 1.55, 0]} rotation={[Math.PI / 2, 0, 0]} material={ironMat}>
              <torusGeometry args={[0.74, 0.05, 5, 12]} />
            </mesh>

            {openSeaUnlocked && (
              <group position={[0, 1.85, 0]}>
                <mesh
                  ref={(el) => {
                    flameRefs.current[idx] = el;
                  }}
                  material={flameMat}
                >
                  <coneGeometry args={[0.62, 1.65, 7]} />
                </mesh>
                <pointLight
                  ref={(el) => {
                    brazierLightsRef.current[idx] = el;
                  }}
                  position={[0, 0.75, 0]}
                  color="#ff9f38"
                  intensity={22}
                  distance={44}
                  decay={1.4}
                />
              </group>
            )}
          </group>
        </group>
      ))}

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
 * Diegetic Micro-Life: Boat Gunwale Whitewater Spray Bursts when rowing across the cove (zero allocations in useFrame).
 */
const DiegeticMicroLife: React.FC = () => {
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const mode = useGameStore((s) => s.mode);
  const sprayRefs = useRef<Array<THREE.Mesh | null>>([]);

  const SPRAY_COUNT = 16;

  const { sprays, sprayGeom, sprayMat } = useMemo(() => {
    const rng = createRng(7412);
    const sList = Array.from({ length: SPRAY_COUNT }, (_, i) => ({
      side: i % 2 === 0 ? -1 : 1,
      phase: (i / SPRAY_COUNT) + rng() * 0.15,
      speed: 1.45 + rng() * 0.75,
      arcOut: 0.75 + rng() * 0.75,
      arcUp: 0.45 + rng() * 0.55,
    }));

    return {
      sprays: sList,
      sprayGeom: new THREE.IcosahedronGeometry(0.11, 0),
      sprayMat: new THREE.MeshBasicMaterial({
        color: '#d4dfdd',
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      }),
    };
  }, []);

  useEffect(() => {
    return () => {
      sprayGeom.dispose();
      sprayMat.dispose();
    };
  }, [sprayGeom, sprayMat]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;

    // Gunwale whitewater spray bursts when sailing in BOAT mode
    const boatSpd = Math.hypot(runtimeState.boat.vx, runtimeState.boat.vz);
    const showSpray = mode === 'BOAT' && boatSpd > 0.35 && graphicsQuality !== 'low';
    const bYaw = runtimeState.boat.yaw;
    const sinY = Math.sin(bYaw);
    const cosY = Math.cos(bYaw);
    const speedFactor = Math.min(1.8, boatSpd / 4.2);

    for (let i = 0; i < SPRAY_COUNT; i++) {
      const m = sprayRefs.current[i];
      if (!m) continue;
      if (!showSpray) {
        m.visible = false;
        continue;
      }
      const sp = sprays[i];
      const life = (t * sp.speed + sp.phase) % 1.0;
      // Local boat coords: bow at -Z, sides at ±X
      const localX = sp.side * (0.72 + life * sp.arcOut * speedFactor);
      const localZ = -1.25 + life * 1.55;
      const localY = 0.12 + Math.sin(life * Math.PI) * sp.arcUp * speedFactor;

      const wx = runtimeState.boat.x + localX * cosY + localZ * sinY;
      const wz = runtimeState.boat.z - localX * sinY + localZ * cosY;
      const wy = runtimeState.boat.y + localY;
      m.position.set(wx, wy, wz);
      const s = Math.sin(life * Math.PI) * (0.65 + speedFactor * 0.55);
      m.scale.setScalar(Math.max(0.01, s));
      m.visible = s > 0.08;
    }
  });

  return (
    <group>
      {sprays.map((_, idx) => (
        <mesh
          key={`s-${idx}`}
          ref={(el) => {
            sprayRefs.current[idx] = el;
          }}
          geometry={sprayGeom}
          material={sprayMat}
          frustumCulled={false}
        />
      ))}
    </group>
  );
};

/**
 * Heavy slanted wind-driven Finistère rain squall scaled dynamically by `graphicsQuality` & `storyWeatherStage`.
 */
const BretonStormRain: React.FC<{
  squallRef: React.MutableRefObject<number>;
  stormBreakRef: React.MutableRefObject<number>;
  coastProxRef: React.MutableRefObject<number>;
}> = ({ squallRef, stormBreakRef, coastProxRef }) => {
  const mode = useGameStore((s) => s.mode);
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const linesRef = useRef<THREE.LineSegments>(null);
  const splashRefs = useRef<Array<THREE.Mesh | null>>([]);

  const MAX_DROPS = 720;
  const SPLASH_COUNT = 22;
  const BOX_XZ = 36;
  const BOX_Y = 19;

  const { geometry, material, baseOffsets, splashData, splashGeom, splashMat } = useMemo(() => {
    const rng = createRng(991);
    const positions = new Float32Array(MAX_DROPS * 2 * 3);
    const offsets = new Float32Array(MAX_DROPS * 3);

    for (let i = 0; i < MAX_DROPS; i++) {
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
    const activeDrops = graphicsQuality === 'low' ? 260 : graphicsQuality === 'medium' ? 480 : MAX_DROPS;
    geometry.setDrawRange(0, activeDrops * 2);
  }, [graphicsQuality, geometry]);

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
    const sql = squallRef.current;
    const brk = stormBreakRef.current;
    // Inland sheltered woods have softer vertical drizzle (0.58..1.0); coast unleashes howling slanted rain!
    const coastExposure = 0.58 + coastProxRef.current * 0.42;

    const activeDrops = graphicsQuality === 'low' ? 260 : graphicsQuality === 'medium' ? 480 : MAX_DROPS;
    const windX = 5.8 * coastExposure * (1.0 + sql * 0.55 - brk * 0.35);
    const windZ = 1.6 * coastExposure * (1.0 + sql * 0.45);
    const fallSpeed = 20.5 * (0.88 + coastProxRef.current * 0.12) * (1.0 + sql * 0.28 - brk * 0.18);
    const slantX = 0.30 * coastExposure * (1.0 + sql * 0.42 - brk * 0.28);
    const streakLen = 1.12 * (0.85 + coastProxRef.current * 0.15) * (1.0 + sql * 0.22);

    material.opacity = Math.max(
      0.07,
      0.32 * (0.64 + coastProxRef.current * 0.36) * (1.0 + sql * 0.42) * (1.0 - brk * 0.58)
    );

    const focusX = mode === 'BOAT' ? runtimeState.boat.x : runtimeState.player.x;
    const focusY = mode === 'BOAT' ? runtimeState.boat.y + 1.5 : runtimeState.player.y + 1.5;
    const focusZ = mode === 'BOAT' ? runtimeState.boat.z : runtimeState.player.z;

    const attr = geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const halfXZ = BOX_XZ * 0.5;

    for (let i = 0; i < activeDrops; i++) {
      const oi = i * 3;
      let ox = baseOffsets[oi + 0] + windX * delta;
      let oy = baseOffsets[oi + 1] - fallSpeed * delta;
      let oz = baseOffsets[oi + 2] + windZ * delta;

      if (oy < 0) oy += BOX_Y;
      if (ox > halfXZ) ox -= BOX_XZ;
      if (ox < -halfXZ) ox += BOX_XZ;
      if (oz > halfXZ) oz -= BOX_XZ;
      if (oz < -halfXZ) oz += BOX_XZ;

      baseOffsets[oi + 0] = ox;
      baseOffsets[oi + 1] = oy;
      baseOffsets[oi + 2] = oz;

      const wx = focusX + ox;
      let wy = focusY - 3.2 + oy;
      const wz = focusZ + oz;

      if (isInsideTavern(wx, wz) || isInsideChapel(wx, wz) || isInsideBraspartsChapel(wx, wz)) {
        wy = -50;
      }

      const idx = i * 6;
      arr[idx + 0] = wx;
      arr[idx + 1] = wy;
      arr[idx + 2] = wz;
      arr[idx + 3] = wx + slantX;
      arr[idx + 4] = wy - streakLen;
      arr[idx + 5] = wz + 0.08;
    }

    attr.needsUpdate = true;

    const enableSplashes = graphicsQuality !== 'low';
    for (let i = 0; i < splashData.length; i++) {
      const m = splashRefs.current[i];
      if (!m) continue;
      if (!enableSplashes) {
        m.visible = false;
        continue;
      }
      const sp = splashData[i];
      const life = (t * sp.speed + sp.phase) % 1.0;
      const sx = focusX + sp.ox;
      const sz = focusZ + sp.oz;
      if (isInsideTavern(sx, sz) || isInsideChapel(sx, sz) || isInsideBraspartsChapel(sx, sz)) {
        m.visible = false;
        continue;
      }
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
 * Full "Crique de Crozon" V6 Living World Environment:
 * - 3-Stage Dynamic Story Weather ('drizzle' -> 'squall' -> 'storm_break')
 * - Enterable Candlelit Ruined Breton Chapel Nave w/ Altar, 6 Candles & Médaillon de Sainte-Marine Relic
 * - Distant Haunting Drowned Spires of Ys Vista beyond the Open Sea Gate
 * - Diegetic Micro-Life (Drifting Amber Embers + Boat Gunwale Spray)
 * - Graphics Quality Presets ('low' / 'medium' / 'high') & Zero toNonIndexed() warnings!
 */
/**
 * Builds a compact 256x128 zero-network Breton Overcast Storm equirectangular CanvasTexture
 * fed into THREE.PMREMGenerator so PBR metallic iron helms, steel pauldrons, brass hilts,
 * gold harp strings, and wet oilskin coats gleam with moody Dark Souls / Bloodborne reflections.
 */
function createStormEquirectCanvasTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Vertical Breton storm sky -> misty horizon -> damp dark earth nadir
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#232d33');
  grad.addColorStop(0.28, '#3a474f');
  grad.addColorStop(0.47, '#5c6d75');
  grad.addColorStop(0.52, '#6c7c82');
  grad.addColorStop(0.57, '#283234');
  grad.addColorStop(0.75, '#1c2222');
  grad.addColorStop(1.0, '#181d1c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft pale silver-ochre northern Atlantic cloudbreak highlight (gives forged steel realistic specular sheen!)
  const drawHighlight = (cx: number, cy: number, rx: number, ry: number, core: string, mid: string) => {
    for (const ox of [-w, 0, w]) {
      ctx.save();
      ctx.translate(cx + ox, cy);
      ctx.scale(1, ry / rx);
      const rg = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
      rg.addColorStop(0, core);
      rg.addColorStop(0.45, mid);
      rg.addColorStop(1, 'rgba(92, 109, 117, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };

  // Primary pale silver-ochre cloudbreak specular source
  drawHighlight(w * 0.62, h * 0.41, 62, 26, 'rgba(232, 226, 208, 0.95)', 'rgba(210, 206, 192, 0.52)');
  // Secondary soft overcast sky reflection patch opposite so dark armor flanks catch cool storm rim
  drawHighlight(w * 0.18, h * 0.34, 54, 22, 'rgba(156, 174, 182, 0.58)', 'rgba(104, 122, 130, 0.24)');
  // Subtle warm-amber low-horizon bounce so lower steel plates & brass trims retain rich depth
  drawHighlight(w * 0.42, h * 0.56, 48, 16, 'rgba(148, 116, 76, 0.34)', 'rgba(90, 72, 52, 0.12)');

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const CrozonCove: React.FC = () => {
  const { gl, scene } = useThree();
  const storyWeatherStage = useGameStore((s) => s.storyWeatherStage);
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);

  // Build procedural Breton Storm PMREM Environment Map ONCE for PBR metallic/roughness characters
  useEffect(() => {
    const equirectTex = createStormEquirectCanvasTexture();
    if (!equirectTex) return;

    const pmremGenerator = new THREE.PMREMGenerator(gl);
    pmremGenerator.compileEquirectangularShader();
    const envRT = pmremGenerator.fromEquirectangular(equirectTex);

    const prevEnv = scene.environment;
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.92;

    return () => {
      scene.environment = prevEnv;
      envRT.dispose();
      equirectTex.dispose();
      pmremGenerator.dispose();
    };
  }, [gl, scene]);

  const bgColorRef = useRef<THREE.Color>(null);
  const fogRef = useRef<THREE.Fog>(null);
  const skyMeshRef = useRef<THREE.Mesh>(null);
  const oceanMeshRef = useRef<THREE.Mesh>(null);
  const skyMatRef = useRef<THREE.ShaderMaterial>(null);
  const seaMatRef = useRef<THREE.ShaderMaterial>(null);
  const creekMatRef = useRef<THREE.ShaderMaterial>(null);
  const stormLightRef = useRef<THREE.DirectionalLight>(null);
  const horizonFlashLightRef = useRef<THREE.DirectionalLight>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight>(null);
  const ambientLightRef = useRef<THREE.AmbientLight>(null);
  const mistRefs = useRef<Array<THREE.Mesh | null>>([]);

  // Smoothly damped continuous weather, coast & Yeun Elez basin scalars (zero allocations in useFrame)
  const squallWeightRef = useRef<number>(0);
  const stormBreakWeightRef = useRef<number>(0);
  const coastProxRef = useRef<number>(0);
  const yeunWeightRef = useRef<number>(0);
  const scratchFogColRef = useRef<THREE.Color>(new THREE.Color('#4e5a56'));
  const scratchDirColRef = useRef<THREE.Color>(new THREE.Color('#cbd6da'));
  const scratchHoriColRef = useRef<THREE.Color>(new THREE.Color('#c2c7bd'));

  const weatherColors = useMemo(
    () => ({
      fogInland: new THREE.Color('#4e5a56'),
      fogDrizzle: new THREE.Color('#4b585d'),
      fogSquall: new THREE.Color('#323e44'),
      fogBreak: new THREE.Color('#5b6a70'),
      fogYeun: new THREE.Color('#3b4943'),
      dirDrizzle: new THREE.Color('#cbd6da'),
      dirSquall: new THREE.Color('#9fb3bd'),
      dirBreak: new THREE.Color('#e8e1d2'),
      horiDrizzle: new THREE.Color('#c2c7bd'),
      horiSquall: new THREE.Color('#94a6ad'),
      horiBreak: new THREE.Color('#ede2c4'),
    }),
    []
  );

  const {
    skyMat,
    oceanGeom,
    seaMat,
    creekGeom,
    creekMat,
    outlineMat,
    woodMat,
    darkWoodMat,
    ropeMat,
    ironMat,
    pierLanternGlowMat,
    mistConfigs,
    mistMaterials,
  } = useMemo(() => {
    const outline = createInkOutlineMaterial('#0b0f11');

    // 1. Watertight non-uniform rectilinear Atlantic ocean grid (±1400m horizon, 2.0m inner cells)
    const oGeom = buildHorizonOceanGeometry();

    // 2. Sculpted Curved Highland Creek Ribbon (Ruisseau de Ker-Ys) following getCreekCenterZ(x) at y = 6.75m
    const cGeom = new THREE.PlaneGeometry(96, 6.2, 120, 8);
    cGeom.rotateX(-Math.PI / 2);
    const cPos = cGeom.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const vx = cPos.getX(i);
      const vzLocal = cPos.getZ(i);
      const cz = getCreekCenterZ(vx);
      // Narrow creek half-width gently from 3.1m to 2.28m under bridge (x ∈ [-8.5, +0.5])
      // so water stays strictly inside the 2.45m stone arch opening without clipping masonry legs
      const bridgeDistX = Math.abs(vx + 4.0);
      const tNarrow = Math.max(0, Math.min(1, (bridgeDistX - 2.9) / 1.6));
      const smoothOut = tNarrow * tNarrow * (3 - 2 * tNarrow);
      const halfWidthScale = 2.28 / 3.1 + (1 - 2.28 / 3.1) * smoothOut;
      // Flush at y = 6.75m under creekBridge (-4, 73.2, deckY = 8.2m), cascading gently down outer ravines
      const outerDrop = Math.max(0, Math.abs(vx) - 24) * 0.012;
      cPos.setXYZ(i, vx, 6.75 - outerDrop, cz + vzLocal * halfWidthScale);
    }
    cGeom.computeVertexNormals();

    // 3. Multi-Layered Curl-Noise Mist Banks across both the Atlantic Cove & Inland Creek Valley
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
      { pos: [-18, 7.9, 73] as [number, number, number], scale: [22, 5.2, 1] as [number, number, number], rotY: 0.18, speed: 0.28, seed: 11.7, op: 0.20 },
      { pos: [14, 7.8, 74] as [number, number, number], scale: [22, 5.2, 1] as [number, number, number], rotY: -0.22, speed: 0.26, seed: 12.9, op: 0.19 },
    ];
    const mMats = mConfigs.map((cfg) => createMistShaderMaterial(cfg.seed, cfg.op, '#7b8b8e'));

    return {
      skyMat: createBretonSkyShaderMaterial(),
      oceanGeom: oGeom,
      seaMat: createBretonSeaShaderMaterial(),
      creekGeom: cGeom,
      creekMat: createCreekStreamShaderMaterial(),
      outlineMat: outline,
      woodMat: createBdToonMaterial('#5c4b3c', { textureKind: 'wood', textureRepeat: [1, 2] }),
      darkWoodMat: createBdToonMaterial('#41352b', { textureKind: 'wood', textureRepeat: [2, 1] }),
      ropeMat: createBdToonMaterial('#827458', { textureKind: 'hatch', textureRepeat: 2 }),
      ironMat: createBdToonMaterial('#21272b', { rimColor: '#6d7c82', rimStrength: 0.14 }),
      pierLanternGlowMat: createBdToonMaterial('#f7ba5c', {
        emissive: '#e89635',
        emissiveIntensity: 2.5,
      }),
      mistConfigs: mConfigs,
      mistMaterials: mMats,
    };
  }, []);

  useEffect(() => {
    return () => {
      skyMat.dispose();
      oceanGeom.dispose();
      seaMat.dispose();
      creekGeom.dispose();
      creekMat.dispose();
      woodMat.dispose();
      darkWoodMat.dispose();
      ropeMat.dispose();
      ironMat.dispose();
      pierLanternGlowMat.dispose();
      mistMaterials.forEach((m) => m.dispose());
    };
  }, [
    skyMat,
    oceanGeom,
    seaMat,
    creekGeom,
    creekMat,
    woodMat,
    darkWoodMat,
    ropeMat,
    ironMat,
    pierLanternGlowMat,
    mistMaterials,
  ]);

  useFrame(({ clock }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;

    // Live player/boat position for dynamic open-world atmosphere, sky/ocean tracking & crisp shadow frustum
    const isBoat = useGameStore.getState().mode === 'BOAT';
    const focusX = isBoat ? runtimeState.boat.x : runtimeState.player.x;
    const focusY = isBoat ? runtimeState.boat.y : runtimeState.player.y;
    const focusZ = isBoat ? runtimeState.boat.z : runtimeState.player.z;

    if (skyMeshRef.current) {
      skyMeshRef.current.position.set(focusX, 0, focusZ);
    }
    if (oceanMeshRef.current) {
      // Snap ocean grid to 4m (exact 2x multiple of the 2.0m inner cell spacing) so waves stay rock-steady
      const oceanX = Math.round(focusX * 0.25) * 4.0;
      const oceanZ = Math.round(focusZ * 0.25) * 4.0;
      oceanMeshRef.current.position.set(oceanX, WATER_LEVEL, oceanZ);
    }

    const targetCoast = getCoastProximity(focusX, focusZ);
    const targetYeun = isInsideYeunBasin(focusX, focusZ) ? 1.0 : 0.0;
    const targetSquall = storyWeatherStage === 'squall' ? 1.0 : 0.0;
    const targetBreak = storyWeatherStage === 'storm_break' ? 1.0 : 0.0;
    const blendRate = 1.0 - Math.exp(-delta * 1.15);
    squallWeightRef.current += (targetSquall - squallWeightRef.current) * blendRate;
    stormBreakWeightRef.current += (targetBreak - stormBreakWeightRef.current) * blendRate;
    coastProxRef.current += (targetCoast - coastProxRef.current) * blendRate;
    yeunWeightRef.current += (targetYeun - yeunWeightRef.current) * blendRate;

    const sql = squallWeightRef.current;
    const brk = stormBreakWeightRef.current;
    const coast = coastProxRef.current;
    const yeun = yeunWeightRef.current;

    const period = sql > 0.5 ? 6.8 : brk > 0.5 ? 32.0 : 17.4;
    const cycle = t % period;
    const triggerAt = period * 0.62;
    let flash = 0;
    if (cycle > triggerAt && cycle < triggerAt + 0.14) {
      flash = Math.sin(((cycle - triggerAt) / 0.14) * Math.PI) * (0.72 + sql * 0.42);
    } else if (cycle > triggerAt + 0.24 && cycle < triggerAt + 0.48) {
      flash = Math.sin(((cycle - (triggerAt + 0.24)) / 0.24) * Math.PI) * (1.0 + sql * 0.35);
    }
    flash *= (1.0 - brk * 0.7) * (0.65 + coast * 0.35);

    const fogCol = scratchFogColRef.current
      .copy(weatherColors.fogInland)
      .lerp(weatherColors.fogDrizzle, coast)
      .lerp(weatherColors.fogSquall, sql)
      .lerp(weatherColors.fogBreak, brk)
      .lerp(weatherColors.fogYeun, yeun * (0.85 - brk * 0.2));
    const dirCol = scratchDirColRef.current
      .copy(weatherColors.dirDrizzle)
      .lerp(weatherColors.dirSquall, sql)
      .lerp(weatherColors.dirBreak, brk);
    const horiCol = scratchHoriColRef.current
      .copy(weatherColors.horiDrizzle)
      .lerp(weatherColors.horiSquall, sql)
      .lerp(weatherColors.horiBreak, brk);

    // Finistère open-world sightlines: storm_break 95..760, drizzle 65/48..540/440, squall 24..165, Yeun Elez eerie mist
    const baseNear = 65 - coast * 17;
    const baseFar = 540 - coast * 100;
    let fogNearVal = baseNear * (1 - sql) + 24 * sql;
    let fogFarVal = baseFar * (1 - sql) + 165 * sql;
    fogNearVal = fogNearVal * (1 - brk) + 95 * brk;
    fogFarVal = fogFarVal * (1 - brk) + 760 * brk;
    if (yeun > 0.001) {
      const yeunNear = 24 + brk * 14;
      const yeunFar = 115 + brk * 45;
      fogNearVal = fogNearVal * (1 - yeun) + yeunNear * yeun;
      fogFarVal = fogFarVal * (1 - yeun) + yeunFar * yeun;
    }

    if (bgColorRef.current) {
      bgColorRef.current.copy(fogCol);
    }
    if (fogRef.current) {
      fogRef.current.color.copy(fogCol);
      fogRef.current.near = fogNearVal;
      fogRef.current.far = fogFarVal;
    }

    if (stormLightRef.current) {
      stormLightRef.current.color.copy(dirCol);
      stormLightRef.current.intensity = 1.84 - sql * 0.38 + brk * 0.46 + flash * 0.62 - yeun * 0.22;
      // Snap shadow camera follow to 2m grid in X/Y/Z so high peaks (Brasparts 74m, Roc'h Ruz 92m) cast crisp shadows
      const snapX = Math.round(focusX * 0.5) * 2.0;
      const snapY = Math.round(focusY * 0.5) * 2.0;
      const snapZ = Math.round(focusZ * 0.5) * 2.0;
      stormLightRef.current.position.set(snapX - 24, snapY + 42, snapZ + 20);
      stormLightRef.current.target.position.set(snapX, snapY, snapZ);
      stormLightRef.current.target.updateMatrixWorld();
    }
    if (horizonFlashLightRef.current) {
      horizonFlashLightRef.current.color.copy(horiCol);
      horizonFlashLightRef.current.intensity = 0.64 - sql * 0.18 + brk * 0.62 + flash * 1.35;
    }
    if (hemiLightRef.current) {
      hemiLightRef.current.intensity = 1.18 - sql * 0.24 + brk * 0.22 - yeun * 0.12;
    }
    if (ambientLightRef.current) {
      ambientLightRef.current.intensity = 0.32 - sql * 0.08 + brk * 0.08;
    }

    if (skyMatRef.current) {
      skyMatRef.current.uniforms.uTime.value = t;
      skyMatRef.current.uniforms.uLightning.value = flash;
      skyMatRef.current.uniforms.uSquall.value = sql;
      skyMatRef.current.uniforms.uStormBreak.value = brk;
      skyMatRef.current.uniforms.uFogColor.value.copy(fogCol);
    }
    if (seaMatRef.current) {
      seaMatRef.current.uniforms.uTime.value = t;
      seaMatRef.current.uniforms.uLightning.value = flash;
      seaMatRef.current.uniforms.uSquall.value = sql;
      seaMatRef.current.uniforms.uStormBreak.value = brk;
      seaMatRef.current.uniforms.uFogColor.value.copy(fogCol);
      seaMatRef.current.uniforms.uFogNear.value = fogNearVal;
      seaMatRef.current.uniforms.uFogFar.value = fogFarVal;
    }
    if (creekMatRef.current) {
      creekMatRef.current.uniforms.uTime.value = t;
      creekMatRef.current.uniforms.uLightning.value = flash;
      creekMatRef.current.uniforms.uFogColor.value.copy(fogCol);
      creekMatRef.current.uniforms.uFogNear.value = fogNearVal;
      creekMatRef.current.uniforms.uFogFar.value = fogFarVal;
    }

    for (let i = 0; i < mistConfigs.length; i++) {
      const cfg = mistConfigs[i];
      mistMaterials[i].uniforms.uTime.value = t;
      mistMaterials[i].uniforms.uOpacity.value = cfg.op * (1.0 + sql * 0.25) * (1.0 - brk * 0.32);
      const mesh = mistRefs.current[i];
      if (mesh) {
        mesh.position.x = cfg.pos[0] + Math.sin(t * cfg.speed * 0.45 + cfg.seed) * 4.0;
        mesh.position.y = cfg.pos[1] + Math.cos(t * cfg.speed * 0.5 + cfg.seed) * 0.42;
      }
    }
  });

  const shadowMapSize = graphicsQuality === 'low' ? 1024 : 2048;

  return (
    <group>
      {/* Dynamic 3-Stage Story Weather, Inland-to-Coast & Yeun Elez Sky + Fog */}
      <color ref={bgColorRef} attach="background" args={['#4e5a56']} />
      <fog ref={fogRef} attach="fog" args={['#4e5a56', 65, 540]} />

      <mesh ref={skyMeshRef} position={[0, 0, 100]} renderOrder={-10} frustumCulled={false}>
        <sphereGeometry args={[1350, 36, 24]} />
        <primitive object={skyMat} ref={skyMatRef} attach="material" />
      </mesh>

      {/* Dynamic Volumetric Cloudbreak Light Shafts (God-Rays) */}
      <CloudbreakLightShafts
        stormBreakRef={stormBreakWeightRef}
        squallRef={squallWeightRef}
      />

      {/* Wheeling Flock of 7 Distant Breton Ravens */}
      <BretonRavens />

      {/* Dynamic Player-Tracking Storm Skylight + Horizon Fill + Hemisphere */}
      <directionalLight
        ref={stormLightRef}
        position={[-26, 51, 120]}
        color="#cbd6da"
        intensity={1.84}
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-near={2}
        shadow-camera-far={180}
        shadow-camera-left={-52}
        shadow-camera-right={52}
        shadow-camera-top={52}
        shadow-camera-bottom={-52}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      <directionalLight
        ref={horizonFlashLightRef}
        position={[34, 18, -36]}
        color="#c2c7bd"
        intensity={0.64}
      />
      <hemisphereLight ref={hemiLightRef} args={['#84949a', '#343e41', 1.18]} />
      <ambientLight ref={ambientLightRef} color="#526065" intensity={0.32} />

      {/* V11 16x16 Chunked LOD Finistère Terrain (1,280 x 1,280m, 5-biome gouache + ink hatching) */}
      <FinistereTerrain />

      {/* Animated Highland Breton Brook (Ruisseau de Ker-Ys) flowing under the Stone Arch Bridge */}
      <mesh geometry={creekGeom} renderOrder={2}>
        <primitive object={creekMat} ref={creekMatRef} attach="material" />
      </mesh>

      {/* Crack-free Horizon-Spanning Stormy Atlantic Ocean (2.0m inner cells -> ±1400m horizon, 1 draw call) */}
      <mesh
        ref={oceanMeshRef}
        geometry={oceanGeom}
        position={[0, WATER_LEVEL, 0]}
        receiveShadow
        frustumCulled={false}
      >
        <primitive object={seaMat} ref={seaMatRef} attach="material" />
      </mesh>

      {/* Coastal Flora, Trees, Chiseled Dolmen, Sea Stacks (incl. Tas de Pois), Coastal Lore Steles & Shipwreck */}
      <CrozonFloraAndRocks />

      {/* V8 Breton Countryside: Hameau de Ker-Ys, Stone Arch Bridge, Megalithic Barrow Circle, Inland Woods & Steles */}
      <CrozonCountryside />

      {/* V11 Finistère Open World Landmarks: Pen-Hir, Yeun Elez & Causeways, Brasparts Chapel, Roc'h Ruz, Calvaires & Steles */}
      <FinistereLandmarks />

      {/* V11 Streamed Chunk Scatter: Pooled Instanced Oaks, Pines, Granite/Quartz Tors, Ruin Walls & Flora Tufts */}
      <FinistereScatter />

      {/* Four Weathered Dark Oak Piers with Amber Storm Lanterns */}
      {PIERS.map((pier) => (
        <WoodenPier
          key={pier.id}
          pier={pier}
          tipPos={
            pier.id === 'boarding'
              ? WORLD_LANDMARKS.boardingPierTip
              : pier.id === 'chapel'
              ? WORLD_LANDMARKS.chapelPierTip
              : pier.id === 'penhir'
              ? WORLD_LANDMARKS.penHirPierTip
              : WORLD_LANDMARKS.eastPierTip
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

      {/* Enterable Candlelit Ruined 14th-Century Breton Chapel Nave on the North-East Islet */}
      <RuinedChapel outlineMat={outlineMat} />

      {/* Distant 14th-Century Breton Coastal Keep & Village Silhouette */}
      <DistantCoastalKeep />

      {/* Haunting Distant Drowned Spires of Ys rising from the Northern Atlantic */}
      <DrownedSpiresOfYs stormBreakRef={stormBreakWeightRef} />

      {/* Twin Jagged Reef-Gate Pillars & Wrought-Iron Medieval Beacon Braziers */}
      <OpenSeaGate outlineMat={outlineMat} />

      {/* Diegetic Micro-Life: Drifting Amber Embers & Boat Gunwale Spray */}
      <DiegeticMicroLife />

      {/* Graphics-Scaled Dynamic Finistère Storm Rain Squall (inland sheltered drizzle -> coastal squall) */}
      <BretonStormRain
        squallRef={squallWeightRef}
        stormBreakRef={stormBreakWeightRef}
        coastProxRef={coastProxRef}
      />

      {/* 12 Multi-Layered Curl-Noise Sea & Creek-Valley Mist Banks */}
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
