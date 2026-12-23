import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getTerrainHeight } from '../config/crozonWorld';
import {
  WORLD_SECRETS,
  getStandingStoneWorldPosition,
  getWorldSecretPosition,
  type FracturedCairnSecretDef,
  type SpectralCacheSecretDef,
  type StandingStonesSecretDef,
} from '../config/worldSecrets';
import {
  createBdToonMaterial,
  createInkOutlineMaterial,
} from '../engine/shaders/bdMaterials';
import {
  runtimeState,
  useGameStore,
  type OverworldSpellKind,
} from '../state/gameStore';

// ============================================================================
// OVERWORLD EXPLORATION SECRETS & [R] SPELL PULSE RING (V15)
// Franco-Belgian BD dark-fantasy style:
// - 4 Spectral Caches (stepping-runes + buried Ys reliquary chest)
// - 4 Fractured Cairns (cracked amber-veined granite -> flat rubble when shattered)
// - 3 Standing-Stone Triads (9 carved Breton menhirs w/ runic glyph tablets)
// - Expanding angular ink-rune [R] overworld spell shockwave ring
// Invariants: ZERO SphereGeometry, strictly ascending GLSL smoothstep(lo, hi, x),
// zero useFrame allocations, full GPU disposal on unmount.
// ============================================================================

const PULSE_DURATION_SEC = 1.4;

const SPELL_PRIMARY_COLORS: Record<OverworldSpellKind, THREE.Color> = {
  granit: new THREE.Color('#4cf2df'),
  brume: new THREE.Color('#6be5f5'),
  chant: new THREE.Color('#e5bc5c'),
  ronces: new THREE.Color('#5ef7be'),
};

const SPELL_SECONDARY_COLORS: Record<OverworldSpellKind, THREE.Color> = {
  granit: new THREE.Color('#d9a84e'),
  brume: new THREE.Color('#c8f4ff'),
  chant: new THREE.Color('#80e8cf'),
  ronces: new THREE.Color('#2ea884'),
};

function createPrng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function createFallbackTexture(r: number, g: number, b: number, a = 255): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural Franco-Belgian BD etched stepping-rune decal for spectral_cache trails.
 */
function createSpectralFootprintTexture(): THREE.Texture {
  if (typeof document === 'undefined') return createFallbackTexture(90, 230, 218, 255);
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size * 0.5;
    const cy = size * 0.5;

    // Outer angular diamond seal (ink + spectral cyan)
    ctx.strokeStyle = 'rgba(7, 12, 16, 0.92)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(cx, 24);
    ctx.lineTo(size - 24, cy);
    ctx.lineTo(cx, size - 24);
    ctx.lineTo(24, cy);
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = '#7bf5e8';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Inner Breton chevron + ogham bars
    ctx.strokeStyle = '#d4fff8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, 54);
    ctx.lineTo(cx, size - 54);
    ctx.moveTo(cx - 28, cy - 18);
    ctx.lineTo(cx + 28, cy - 18);
    ctx.moveTo(cx - 22, cy + 16);
    ctx.lineTo(cx + 22, cy + 16);
    ctx.moveTo(cx - 14, 72);
    ctx.lineTo(cx, 54);
    ctx.lineTo(cx + 14, 72);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural carved Breton runic tablet texture for each standing stone glyph.
 */
function createRunicTabletTexture(glyphSymbol: string): THREE.Texture {
  if (typeof document === 'undefined') return createFallbackTexture(120, 220, 210, 255);
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Weathered slate-granite stone background
    ctx.fillStyle = '#252c30';
    ctx.fillRect(0, 0, w, h);

    // Subtle hand-inked cross-hatching lines
    ctx.strokeStyle = 'rgba(9, 12, 14, 0.45)';
    ctx.lineWidth = 2;
    for (let y = 12; y < h; y += 16) {
      ctx.beginPath();
      ctx.moveTo(10, y);
      ctx.lineTo(w - 10, y + 4);
      ctx.stroke();
    }

    // Carved border frame
    ctx.strokeStyle = '#090c0e';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.strokeStyle = '#8ef5ea';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(14, 14, w - 28, h - 28);

    // Ogham side notches
    ctx.strokeStyle = '#7cebe0';
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      const ny = 36 + i * 14;
      ctx.beginPath();
      ctx.moveTo(18, ny);
      ctx.lineTo(30, ny);
      ctx.moveTo(w - 30, h - ny);
      ctx.lineTo(w - 18, h - ny);
      ctx.stroke();
    }

    // Central carved Breton glyph
    ctx.fillStyle = '#070a0c';
    ctx.font = 'bold 74px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(glyphSymbol, w * 0.5 + 2, h * 0.5 + 3);

    ctx.fillStyle = '#d9fff9';
    ctx.fillText(glyphSymbol, w * 0.5, h * 0.5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural Breton altar circle texture for the center of a standing-stone triad.
 */
function createAltarSealTexture(): THREE.Texture {
  if (typeof document === 'undefined') return createFallbackTexture(120, 220, 210, 255);
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size * 0.5;
    const cy = size * 0.5;

    ctx.strokeStyle = 'rgba(7, 10, 12, 0.9)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, 106, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#9cf5ea';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 106, 0, Math.PI * 2);
    ctx.stroke();

    // Inner triangle linking the 3 standing stones
    ctx.strokeStyle = '#e5bc5c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 - Math.PI * 0.5;
      const px = cx + Math.cos(a) * 84;
      const py = cy + Math.sin(a) * 84;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// CUSTOM GLSL SHADER: [R] OVERWORLD SPELL ANGULAR INK-RUNE PULSE RING
// Strictly ascending smoothstep(lo, hi, x) ONLY!
// ============================================================================

const PULSE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PULSE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uSecondaryColor;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    float ang = atan(p.y, p.x);
    // 12-sided angular Breton ink facet modulation
    float facet = abs(cos(ang * 6.0 + uTime * 1.6));
    float ringPos = mix(0.12, 0.92, uProgress);
    float ringDist = abs(r - ringPos);

    // Strictly ascending smoothstep(lo, hi, x): inverted via (1.0 - smoothstep(...))
    float coreBand = 1.0 - smoothstep(0.015, 0.085, ringDist);
    float inkEdge = (1.0 - smoothstep(0.075, 0.135, ringDist)) * smoothstep(0.03, 0.08, ringDist);

    // Inner secondary resonance ring
    float innerPos = max(0.05, ringPos - 0.16);
    float innerDist = abs(r - innerPos);
    float innerBand = (1.0 - smoothstep(0.008, 0.045, innerDist)) * 0.65;

    // 24 radial ogham notches along the primary wavefront
    float notchWave = smoothstep(0.55, 0.85, abs(sin(ang * 12.0 - uTime * 2.4)));
    float notchMask = (1.0 - smoothstep(0.04, 0.12, abs(r - (ringPos - 0.04)))) * notchWave;

    float fadeIn = smoothstep(0.0, 0.08, uProgress);
    float fadeOut = 1.0 - smoothstep(0.58, 1.0, uProgress);
    float env = fadeIn * fadeOut;

    vec3 glowCol = mix(uColor, uSecondaryColor, facet * 0.45 + notchMask * 0.4);
    vec3 inkCol = vec3(0.03, 0.05, 0.07);

    float energy = clamp(coreBand + innerBand + notchMask * 0.55, 0.0, 1.0);
    vec3 finalColor = mix(inkCol, glowCol, smoothstep(0.15, 0.55, energy));
    float alpha = clamp((energy * 0.92 + inkEdge * 0.72) * env, 0.0, 0.95);

    if (alpha < 0.02) discard;
    gl_FragColor = vec4(finalColor, alpha);
  }
`;

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

interface SharedSecretAssets {
  inkMat: THREE.MeshBasicMaterial;
  graniteMat: THREE.MeshToonMaterial;
  rubbleMat: THREE.MeshToonMaterial;
  woodChestMat: THREE.MeshToonMaterial;
  ironBandMat: THREE.MeshToonMaterial;
  brassClaspMat: THREE.MeshToonMaterial;
  cairnVeinMat: THREE.MeshBasicMaterial;
  footprintTex: THREE.Texture;
  altarSealTex: THREE.Texture;
  chestBodyGeo: THREE.BoxGeometry;
  chestLidGeo: THREE.BoxGeometry;
  chestBandGeo: THREE.BoxGeometry;
  chestClaspGeo: THREE.BoxGeometry;
  footprintPlaneGeo: THREE.PlaneGeometry;
  cairnRockGeo: THREE.OctahedronGeometry;
  cairnVeinGeo: THREE.CylinderGeometry;
  rubbleSlabGeo: THREE.CylinderGeometry;
  standingStoneGeo: THREE.CylinderGeometry;
  tabletPlaneGeo: THREE.PlaneGeometry;
  altarPlinthGeo: THREE.CylinderGeometry;
  altarSealGeo: THREE.PlaneGeometry;
  stoneBaseRingGeo: THREE.RingGeometry;
}

const SpectralCacheSite: React.FC<{
  secret: SpectralCacheSecretDef;
  assets: SharedSecretAssets;
  revealed: boolean;
  unlocked: boolean;
}> = ({ secret, assets, revealed, unlocked }) => {
  const reliquaryRef = useRef<THREE.Group>(null);
  const lidRef = useRef<THREE.Mesh>(null);
  const auraRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const riseRef = useRef<number>(revealed || unlocked ? 1 : 0);

  const footprintMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: assets.footprintTex,
        color: '#5ef7e4',
        transparent: true,
        opacity: 0.08,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [assets.footprintTex]
  );

  useEffect(() => {
    footprintMat.color.set(unlocked ? '#8a7e64' : '#5ef7e4');
  }, [footprintMat, unlocked]);

  useEffect(() => {
    return () => {
      footprintMat.dispose();
    };
  }, [footprintMat]);

  const pos = useMemo(() => getWorldSecretPosition(secret), [secret]);

  // 4 deterministic spectral stepping-runes leading toward the buried cache
  const steps = useMemo(() => {
    const rng = createPrng(secret.seed + 17);
    const baseAngle = rng() * Math.PI * 2;
    const list: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    for (let i = 0; i < 4; i++) {
      const dist = 1.65 + i * 1.45;
      const lateral = (i % 2 === 0 ? 1 : -1) * 0.42;
      const sx = pos.x + Math.cos(baseAngle) * dist - Math.sin(baseAngle) * lateral;
      const sz = pos.z + Math.sin(baseAngle) * dist + Math.cos(baseAngle) * lateral;
      const sy = getTerrainHeight(sx, sz) - pos.y + 0.07;
      list.push({
        x: sx - pos.x,
        y: sy,
        z: sz - pos.z,
        rotY: -baseAngle + Math.PI * 0.5,
      });
    }
    return list;
  }, [secret.seed, pos]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const p = runtimeState.player;
    const dist = Math.hypot(p.x - pos.x, p.z - pos.z);
    const lanternOn = useGameStore.getState().lanternOn;

    const targetRise = unlocked ? 0.85 : revealed ? 1.0 : 0.0;
    riseRef.current += (targetRise - riseRef.current) * Math.min(1, dt * 4.5);

    if (reliquaryRef.current) {
      const visible = riseRef.current > 0.02;
      reliquaryRef.current.visible = visible;
      if (visible) {
        const bob = revealed && !unlocked ? Math.sin(t * 2.6 + secret.seed) * 0.04 : 0;
        reliquaryRef.current.position.y = -0.58 + riseRef.current * 0.82 + bob;
      }
    }

    if (lidRef.current) {
      const targetLidRot = unlocked ? -1.05 : 0;
      lidRef.current.rotation.x += (targetLidRot - lidRef.current.rotation.x) * Math.min(1, dt * 6);
    }

    if (unlocked) {
      footprintMat.opacity = 0.14;
    } else if (revealed) {
      footprintMat.opacity = 0.72 + Math.sin(t * 3.4 + secret.seed) * 0.16;
    } else {
      const proximity = Math.max(0, 1 - dist / (lanternOn ? 14.0 : 8.5));
      const baseGlow = lanternOn ? 0.46 : 0.14;
      footprintMat.opacity = (baseGlow + Math.sin(t * 2.2 + secret.seed) * 0.06) * proximity;
    }

    if (auraRingMatRef.current) {
      if (revealed && !unlocked) {
        auraRingMatRef.current.opacity = 0.58 + Math.sin(t * 3.8 + secret.seed) * 0.18;
      } else if (unlocked) {
        auraRingMatRef.current.opacity = 0.12;
      } else {
        auraRingMatRef.current.opacity = 0.0;
      }
    }
  });

  return (
    <group position={[pos.x, pos.y, pos.z]}>
      {/* Stepping-rune trail on ground */}
      {steps.map((st, idx) => (
        <mesh
          key={idx}
          position={[st.x, st.y, st.z]}
          rotation={[-Math.PI * 0.5, 0, st.rotY]}
          geometry={assets.footprintPlaneGeo}
          material={footprintMat}
        />
      ))}

      {/* Subtle etched ground ring under revealed reliquary */}
      <mesh
        position={[0, 0.08, 0]}
        rotation={[-Math.PI * 0.5, 0, 0]}
        geometry={assets.stoneBaseRingGeo}
      >
        <meshBasicMaterial
          ref={auraRingMatRef}
          color={unlocked ? '#b38d46' : '#5ef7e4'}
          transparent
          opacity={0}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Buried Ys Reliquary Chest (rises out of earth on reveal, opens when unlocked) */}
      <group ref={reliquaryRef} position={[0, -0.58, 0]} visible={false}>
        <mesh
          geometry={assets.chestBodyGeo}
          material={assets.woodChestMat}
          castShadow
          receiveShadow
        />
        <mesh
          geometry={assets.chestBodyGeo}
          material={assets.inkMat}
          scale={[1.06, 1.07, 1.06]}
        />
        {/* Iron binding straps */}
        <mesh position={[-0.26, 0, 0]} geometry={assets.chestBandGeo} material={assets.ironBandMat} />
        <mesh position={[0.26, 0, 0]} geometry={assets.chestBandGeo} material={assets.ironBandMat} />
        {/* Hinged angular lid */}
        <group position={[0, 0.22, -0.22]}>
          <mesh
            ref={lidRef}
            position={[0, 0.06, 0.22]}
            geometry={assets.chestLidGeo}
            material={assets.woodChestMat}
            castShadow
          />
        </group>
        {/* Brass lock clasp */}
        <mesh
          position={[0, 0.12, 0.26]}
          geometry={assets.chestClaspGeo}
          material={assets.brassClaspMat}
        />
      </group>
    </group>
  );
};

const FracturedCairnSite: React.FC<{
  secret: FracturedCairnSecretDef;
  assets: SharedSecretAssets;
  unlocked: boolean;
}> = ({ secret, assets, unlocked }) => {
  const veinGroupRef = useRef<THREE.Group>(null);
  const pos = useMemo(() => getWorldSecretPosition(secret), [secret]);

  const { boulders, veins, rubble } = useMemo(() => {
    const rng = createPrng(secret.seed + 31);
    const bList: Array<{
      pos: [number, number, number];
      rot: [number, number, number];
      scale: [number, number, number];
    }> = [
      { pos: [0, 0.58, 0], rot: [0.15, rng() * Math.PI, -0.1], scale: [1.08, 0.85, 0.98] },
      { pos: [-0.62, 0.38, 0.34], rot: [0.3, rng() * Math.PI, 0.22], scale: [0.78, 0.62, 0.74] },
      { pos: [0.58, 0.36, -0.28], rot: [-0.24, rng() * Math.PI, 0.18], scale: [0.76, 0.58, 0.72] },
      { pos: [0.14, 1.18, 0.08], rot: [0.18, rng() * Math.PI, -0.22], scale: [0.68, 0.62, 0.64] },
      { pos: [-0.28, 0.94, -0.34], rot: [-0.28, rng() * Math.PI, 0.32], scale: [0.56, 0.52, 0.52] },
    ];

    const vList: Array<{
      pos: [number, number, number];
      rot: [number, number, number];
      scale: [number, number, number];
    }> = [
      { pos: [0.06, 0.66, 0.52], rot: [0.22, 0.3, 0.45], scale: [0.11, 0.85, 0.08] },
      { pos: [-0.46, 0.54, 0.18], rot: [-0.18, 1.4, -0.52], scale: [0.1, 0.76, 0.08] },
      { pos: [0.42, 0.62, -0.18], rot: [0.26, -0.8, 0.38], scale: [0.1, 0.72, 0.08] },
      { pos: [-0.08, 1.02, -0.24], rot: [0.35, 0.5, -0.25], scale: [0.09, 0.64, 0.07] },
    ];

    const rList: Array<{
      pos: [number, number, number];
      rot: [number, number, number];
      scale: [number, number, number];
    }> = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rng() * 0.45;
      const r = 0.45 + rng() * 1.15;
      rList.push({
        pos: [Math.cos(a) * r, 0.1 + rng() * 0.08, Math.sin(a) * r],
        rot: [rng() * 0.25, rng() * Math.PI * 2, rng() * 0.25],
        scale: [0.48 + rng() * 0.42, 0.22 + rng() * 0.16, 0.44 + rng() * 0.36],
      });
    }

    return { boulders: bList, veins: vList, rubble: rList };
  }, [secret.seed]);

  useFrame((state) => {
    if (unlocked || !veinGroupRef.current) return;
    const pulse = 0.92 + Math.sin(state.clock.elapsedTime * 3.1 + secret.seed) * 0.12;
    veinGroupRef.current.scale.set(pulse, 1, pulse);
  });

  return (
    <group position={[pos.x, pos.y, pos.z]}>
      {!unlocked ? (
        <group>
          {/* Jagged cracked granite cairn boulders */}
          {boulders.map((b, idx) => (
            <group key={idx} position={b.pos} rotation={b.rot} scale={b.scale}>
              <mesh
                geometry={assets.cairnRockGeo}
                material={assets.graniteMat}
                castShadow
                receiveShadow
              />
              <mesh
                geometry={assets.cairnRockGeo}
                material={assets.inkMat}
                scale={[1.05, 1.05, 1.05]}
              />
            </group>
          ))}
          {/* Warm amber fracture veins peeking through cracks */}
          <group ref={veinGroupRef}>
            {veins.map((v, idx) => (
              <mesh
                key={idx}
                position={v.pos}
                rotation={v.rot}
                scale={v.scale}
                geometry={assets.cairnVeinGeo}
                material={assets.cairnVeinMat}
              />
            ))}
          </group>
        </group>
      ) : (
        <group>
          {/* Collapsed low flat rubble stones */}
          {rubble.map((r, idx) => (
            <group key={idx} position={r.pos} rotation={r.rot} scale={r.scale}>
              <mesh
                geometry={assets.rubbleSlabGeo}
                material={assets.rubbleMat}
                receiveShadow
              />
              <mesh
                geometry={assets.rubbleSlabGeo}
                material={assets.inkMat}
                scale={[1.06, 1.08, 1.06]}
              />
            </group>
          ))}
        </group>
      )}
    </group>
  );
};

const StandingStonesSite: React.FC<{
  secret: StandingStonesSecretDef;
  assets: SharedSecretAssets;
  tabletTextures: Map<string, THREE.Texture>;
  progress: number[];
  unlocked: boolean;
}> = ({ secret, assets, tabletTextures, progress, unlocked }) => {
  const centerPos = useMemo(() => getWorldSecretPosition(secret), [secret]);
  const altarSealMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const stoneGlowRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([null, null, null]);

  const stonePlacements = useMemo(() => {
    return secret.stones.map((stone) => {
      const wp = getStandingStoneWorldPosition(secret, stone.index);
      const yawToCenter = Math.atan2(centerPos.x - wp.x, centerPos.z - wp.z);
      return {
        stone,
        x: wp.x - centerPos.x,
        y: wp.y - centerPos.y,
        z: wp.z - centerPos.z,
        yaw: yawToCenter,
        height: 2.35 + (stone.index % 2) * 0.24,
      };
    });
  }, [secret, centerPos]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const pulse = 0.8 + Math.sin(t * 2.8 + secret.seed) * 0.2;

    if (altarSealMatRef.current) {
      if (unlocked) {
        altarSealMatRef.current.opacity = 0.85;
      } else if (progress.length > 0) {
        altarSealMatRef.current.opacity = 0.42 + progress.length * 0.16;
      } else {
        altarSealMatRef.current.opacity = 0.22 + Math.sin(t * 1.8 + secret.seed) * 0.06;
      }
    }

    for (let i = 0; i < 3; i++) {
      const mat = stoneGlowRefs.current[i];
      if (!mat) continue;
      const isLit = unlocked || progress.includes(i);
      mat.opacity = isLit ? (unlocked ? 0.72 : 0.65 * pulse) : 0.12;
    }
  });

  return (
    <group position={[centerPos.x, centerPos.y, centerPos.z]}>
      {/* Central low carved Breton altar plinth */}
      <mesh
        position={[0, 0.16, 0]}
        geometry={assets.altarPlinthGeo}
        material={assets.graniteMat}
        receiveShadow
        castShadow
      />
      <mesh
        position={[0, 0.16, 0]}
        geometry={assets.altarPlinthGeo}
        material={assets.inkMat}
        scale={[1.05, 1.08, 1.05]}
      />
      <mesh
        position={[0, 0.34, 0]}
        rotation={[-Math.PI * 0.5, 0, 0]}
        geometry={assets.altarSealGeo}
      >
        <meshBasicMaterial
          ref={altarSealMatRef}
          map={assets.altarSealTex}
          color={unlocked ? '#e5bc5c' : '#5ccbc2'}
          transparent
          opacity={0.25}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* 3 upright carved Breton standing stones */}
      {stonePlacements.map((sp) => {
        const isLit = unlocked || progress.includes(sp.stone.index);
        const tex = tabletTextures.get(sp.stone.glyphSymbol);
        return (
          <group
            key={sp.stone.index}
            position={[sp.x, sp.y, sp.z]}
            rotation={[0, sp.yaw, 0]}
          >
            {/* Menhir granite shaft + ink outline */}
            <mesh
              position={[0, sp.height * 0.5, 0]}
              scale={[1, sp.height / 2.4, 1]}
              geometry={assets.standingStoneGeo}
              material={assets.graniteMat}
              castShadow
              receiveShadow
            />
            <mesh
              position={[0, sp.height * 0.5, 0]}
              scale={[1.07, (sp.height / 2.4) * 1.03, 1.07]}
              geometry={assets.standingStoneGeo}
              material={assets.inkMat}
            />

            {/* Runic carved tablet face (inward-facing toward the circle) */}
            <mesh position={[0, sp.height * 0.52, 0.44]} geometry={assets.tabletPlaneGeo}>
              <meshBasicMaterial
                map={tex}
                color={unlocked ? '#f5d98e' : isLit ? '#8efbf0' : '#7a8a8e'}
                toneMapped={false}
              />
            </mesh>

            {/* Base resonance ring around each stone */}
            <mesh
              position={[0, 0.08, 0]}
              rotation={[-Math.PI * 0.5, 0, 0]}
              geometry={assets.stoneBaseRingGeo}
            >
              <meshBasicMaterial
                ref={(el) => {
                  stoneGlowRefs.current[sp.stone.index] = el;
                }}
                color={unlocked ? '#e5bc5c' : '#56e8dc'}
                transparent
                opacity={0.12}
                depthWrite={false}
                side={THREE.DoubleSide}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
};

// ============================================================================
// MAIN EXPORTED COMPONENT
// ============================================================================

export function WorldSecrets(): JSX.Element {
  const revealedSecretIds = useGameStore((s) => s.revealedSecretIds);
  const unlockedSecretIds = useGameStore((s) => s.unlockedSecretIds);
  const standingStoneProgress = useGameStore((s) => s.standingStoneProgress);

  const pulseMeshRef = useRef<THREE.Mesh>(null);

  const { assets, tabletTextures, pulseGeo, pulseMat } = useMemo(() => {
    const inkMat = createInkOutlineMaterial('#070a0d');
    const graniteMat = createBdToonMaterial('#5f676b', {
      textureKind: 'granite',
      textureRepeat: [2, 2],
      rimColor: '#9fb4bc',
      rimStrength: 0.22,
    });
    const rubbleMat = createBdToonMaterial('#474e52', {
      textureKind: 'granite',
      textureRepeat: [1.5, 1.5],
      rimColor: '#7b878c',
      rimStrength: 0.14,
    });
    const woodChestMat = createBdToonMaterial('#4a3524', {
      textureKind: 'wood',
      textureRepeat: [1.5, 1.5],
      rimColor: '#7be8dc',
      rimStrength: 0.25,
    });
    const ironBandMat = createBdToonMaterial('#252a2e', {
      textureKind: 'none',
      rimColor: '#8ba4ac',
      rimStrength: 0.25,
    });
    const brassClaspMat = createBdToonMaterial('#c89b4b', {
      textureKind: 'none',
      emissive: '#6e4c14',
      emissiveIntensity: 0.55,
      rimColor: '#f2d68d',
      rimStrength: 0.35,
    });
    const cairnVeinMat = new THREE.MeshBasicMaterial({
      color: '#e8a23c',
      toneMapped: false,
    });

    const footprintTex = createSpectralFootprintTexture();
    const altarSealTex = createAltarSealTexture();

    const shared: SharedSecretAssets = {
      inkMat,
      graniteMat,
      rubbleMat,
      woodChestMat,
      ironBandMat,
      brassClaspMat,
      cairnVeinMat,
      footprintTex,
      altarSealTex,
      chestBodyGeo: new THREE.BoxGeometry(0.82, 0.44, 0.5),
      chestLidGeo: new THREE.BoxGeometry(0.86, 0.14, 0.54),
      chestBandGeo: new THREE.BoxGeometry(0.08, 0.47, 0.53),
      chestClaspGeo: new THREE.BoxGeometry(0.14, 0.16, 0.06),
      footprintPlaneGeo: new THREE.PlaneGeometry(0.85, 0.85),
      cairnRockGeo: new THREE.OctahedronGeometry(0.68, 0),
      cairnVeinGeo: new THREE.CylinderGeometry(0.18, 0.32, 0.9, 4),
      rubbleSlabGeo: new THREE.CylinderGeometry(0.52, 0.64, 0.34, 6),
      standingStoneGeo: new THREE.CylinderGeometry(0.32, 0.52, 2.4, 6),
      tabletPlaneGeo: new THREE.PlaneGeometry(0.46, 0.92),
      altarPlinthGeo: new THREE.CylinderGeometry(0.95, 1.15, 0.32, 6),
      altarSealGeo: new THREE.PlaneGeometry(1.75, 1.75),
      stoneBaseRingGeo: new THREE.RingGeometry(0.68, 0.94, 6),
    };

    const texMap = new Map<string, THREE.Texture>();
    for (let i = 0; i < WORLD_SECRETS.length; i++) {
      const sec = WORLD_SECRETS[i];
      if (sec.kind === 'standing_stones') {
        for (let j = 0; j < sec.stones.length; j++) {
          const sym = sec.stones[j].glyphSymbol;
          if (!texMap.has(sym)) {
            texMap.set(sym, createRunicTabletTexture(sym));
          }
        }
      }
    }

    const pGeo = new THREE.PlaneGeometry(1, 1);
    const pMat = new THREE.ShaderMaterial({
      vertexShader: PULSE_VERTEX_SHADER,
      fragmentShader: PULSE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress: { value: 0 },
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#4cf2df') },
        uSecondaryColor: { value: new THREE.Color('#d9a84e') },
      },
    });

    return { assets: shared, tabletTextures: texMap, pulseGeo: pGeo, pulseMat: pMat };
  }, []);

  // Full GPU disposal on unmount
  useEffect(() => {
    return () => {
      assets.graniteMat.dispose();
      assets.rubbleMat.dispose();
      assets.woodChestMat.dispose();
      assets.ironBandMat.dispose();
      assets.brassClaspMat.dispose();
      assets.cairnVeinMat.dispose();
      assets.footprintTex.dispose();
      assets.altarSealTex.dispose();
      assets.chestBodyGeo.dispose();
      assets.chestLidGeo.dispose();
      assets.chestBandGeo.dispose();
      assets.chestClaspGeo.dispose();
      assets.footprintPlaneGeo.dispose();
      assets.cairnRockGeo.dispose();
      assets.cairnVeinGeo.dispose();
      assets.rubbleSlabGeo.dispose();
      assets.standingStoneGeo.dispose();
      assets.tabletPlaneGeo.dispose();
      assets.altarPlinthGeo.dispose();
      assets.altarSealGeo.dispose();
      assets.stoneBaseRingGeo.dispose();
      tabletTextures.forEach((tex) => tex.dispose());
      pulseGeo.dispose();
      pulseMat.dispose();
    };
  }, [assets, tabletTextures, pulseGeo, pulseMat]);

  const spectralCaches = useMemo(
    () =>
      WORLD_SECRETS.filter(
        (s): s is SpectralCacheSecretDef => s.kind === 'spectral_cache'
      ),
    []
  );
  const fracturedCairns = useMemo(
    () =>
      WORLD_SECRETS.filter(
        (s): s is FracturedCairnSecretDef => s.kind === 'fractured_cairn'
      ),
    []
  );
  const standingStones = useMemo(
    () =>
      WORLD_SECRETS.filter(
        (s): s is StandingStonesSecretDef => s.kind === 'standing_stones'
      ),
    []
  );

  // Zero-GC update for the expanding [R] Overworld Exploration Spell shockwave ring
  useFrame((state) => {
    const mesh = pulseMeshRef.current;
    if (!mesh) return;
    const timer = runtimeState.overworldSpellPulseTimer;
    if (timer <= 0) {
      if (mesh.visible) mesh.visible = false;
      return;
    }

    const progress = Math.max(0, Math.min(1, 1 - timer / PULSE_DURATION_SEC));
    const px = runtimeState.overworldSpellPulseX;
    const pz = runtimeState.overworldSpellPulseZ;
    const groundY = getTerrainHeight(px, pz);

    mesh.visible = true;
    mesh.position.set(px, groundY + 0.18, pz);
    const diameter = 2.4 + progress * 26.0;
    mesh.scale.set(diameter, diameter, 1);

    const kind: OverworldSpellKind = runtimeState.overworldSpellKind ?? 'granit';
    pulseMat.uniforms.uProgress.value = progress;
    pulseMat.uniforms.uTime.value = state.clock.elapsedTime;
    (pulseMat.uniforms.uColor.value as THREE.Color).copy(SPELL_PRIMARY_COLORS[kind]);
    (pulseMat.uniforms.uSecondaryColor.value as THREE.Color).copy(
      SPELL_SECONDARY_COLORS[kind]
    );
  });

  return (
    <group name="v15-world-secrets">
      {spectralCaches.map((secret) => (
        <SpectralCacheSite
          key={secret.id}
          secret={secret}
          assets={assets}
          revealed={revealedSecretIds.includes(secret.id)}
          unlocked={unlockedSecretIds.includes(secret.id)}
        />
      ))}

      {fracturedCairns.map((secret) => (
        <FracturedCairnSite
          key={secret.id}
          secret={secret}
          assets={assets}
          unlocked={unlockedSecretIds.includes(secret.id)}
        />
      ))}

      {standingStones.map((secret) => (
        <StandingStonesSite
          key={secret.id}
          secret={secret}
          assets={assets}
          tabletTextures={tabletTextures}
          progress={standingStoneProgress[secret.id] ?? []}
          unlocked={unlockedSecretIds.includes(secret.id)}
        />
      ))}

      {/* Active [R] Overworld Exploration Spell Pulse Ring (ground-aligned angular ink shockwave) */}
      <mesh
        ref={pulseMeshRef}
        visible={false}
        rotation={[-Math.PI * 0.5, 0, 0]}
        geometry={pulseGeo}
        material={pulseMat}
        frustumCulled={false}
        renderOrder={6}
      />
    </group>
  );
}
