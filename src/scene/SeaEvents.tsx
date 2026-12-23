import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  WATER_LEVEL,
  getTerrainHeight,
  getWaveHeight,
} from '../config/crozonWorld';
import {
  HIDDEN_COVES,
  SEA_GUARDIAN_BUOY,
  SEA_HAZARDS,
  SEA_SALVAGE_NODES,
  getFogBankPosition,
  type HiddenCoveDef,
  type SeaFogBankDef,
  type SeaWhirlpoolDef,
} from '../config/seaEvents';
import {
  createBdToonMaterial,
  createInkOutlineMaterial,
  createMistShaderMaterial,
} from '../engine/shaders/bdMaterials';
import { useGameStore } from '../state/gameStore';

// ============================================================================
// FRANCO-BELGIAN BD SEA SHADERS (strictly ascending smoothstep(lo, hi, x))
// ============================================================================

function createWhirlpoolShaderMaterial(
  spinDir: 1 | -1,
  seed: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSpinDir: { value: spinDir },
      uSeed: { value: seed },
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
      uniform float uSpinDir;
      uniform float uSeed;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 0.99) discard;

        float angle = atan(p.y, p.x);
        float spin = uTime * 1.45 * uSpinDir;
        float spiral = angle * 4.0 + log(max(r, 0.04)) * 7.5 * uSpinDir - spin * 2.4 + uSeed;
        float spiral2 = angle * 7.0 + log(max(r, 0.05)) * 10.0 * uSpinDir - spin * 3.1 - uSeed * 1.3;

        float armWave = 0.5 + 0.5 * sin(spiral);
        float fineWave = 0.5 + 0.5 * sin(spiral2);
        float rings = 0.5 + 0.5 * sin(r * 26.0 - uTime * 3.4);

        // Strictly ascending smoothstep edges only
        float outerMask = 1.0 - smoothstep(0.58, 0.97, r);
        float coreAbyss = 1.0 - smoothstep(0.06, 0.34, r);
        float midRing = smoothstep(0.14, 0.42, r) * (1.0 - smoothstep(0.60, 0.94, r));

        float foamBand = smoothstep(0.62, 0.88, armWave * 0.72 + fineWave * 0.28) * midRing;
        float inkStroke = smoothstep(0.76, 0.94, rings * 0.55 + (1.0 - armWave) * 0.45) * (1.0 - smoothstep(0.66, 0.96, r));

        vec3 abyssInk = vec3(0.025, 0.055, 0.075);
        vec3 deepTeal = vec3(0.085, 0.205, 0.235);
        vec3 paleFoam = vec3(0.76, 0.85, 0.84);
        vec3 spectralCyan = vec3(0.32, 0.78, 0.74);

        vec3 col = mix(deepTeal, abyssInk, coreAbyss * 0.92 + inkStroke * 0.58);
        col = mix(col, spectralCyan, smoothstep(0.45, 0.86, fineWave) * midRing * 0.38);
        col = mix(col, paleFoam, foamBand * 0.78);

        float alpha = (coreAbyss * 0.86 + midRing * (0.34 + foamBand * 0.44 + inkStroke * 0.32)) * outerMask;
        alpha = clamp(alpha, 0.0, 0.90);
        if (alpha < 0.015) discard;

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
  });
}

function createBuoyResonanceShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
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
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 0.99 || uIntensity <= 0.01) discard;

        float angle = atan(p.y, p.x);
        float pulse = fract(r * 2.6 - uTime * 0.38);
        float waveRing = smoothstep(0.18, 0.48, pulse) * (1.0 - smoothstep(0.50, 0.82, pulse));

        float rimRing = smoothstep(0.74, 0.82, r) * (1.0 - smoothstep(0.84, 0.94, r));
        float innerRing = smoothstep(0.30, 0.36, r) * (1.0 - smoothstep(0.38, 0.46, r));
        float ticks = 0.5 + 0.5 * sin(angle * 16.0 + uTime * 0.9);
        float runeGate = smoothstep(0.45, 0.85, ticks);

        float outerFade = 1.0 - smoothstep(0.78, 0.98, r);
        float centerClear = smoothstep(0.14, 0.28, r);

        vec3 tealCol = vec3(0.28, 0.86, 0.80);
        vec3 amberCol = vec3(0.90, 0.71, 0.30);
        vec3 col = mix(tealCol, amberCol, rimRing * 0.65 + runeGate * 0.25);

        float alpha = (waveRing * 0.32 + rimRing * (0.46 + runeGate * 0.26) + innerRing * 0.42) * outerFade * centerClear * uIntensity;
        if (alpha < 0.015) discard;

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.82));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
  });
}

function createLanternFlareShaderMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: 1.0 },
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
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        if (uIntensity <= 0.01) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float horiz = 1.0 - smoothstep(0.05, 0.72, abs(p.x));
        float vert = smoothstep(-0.98, -0.35, p.y) * (1.0 - smoothstep(0.15, 0.98, p.y));
        float core = (1.0 - smoothstep(0.05, 0.55, length(p * vec2(1.4, 1.1))));
        float shimmer = 0.86 + 0.14 * sin(uTime * 3.2 + p.y * 5.0);
        float alpha = (horiz * vert * 0.55 + core * 0.65) * shimmer * uIntensity;
        if (alpha < 0.012) discard;

        vec3 col = mix(uColor, vec3(0.96, 0.93, 0.78), core * 0.55);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.78));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createWaterRippleShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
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
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 0.98) discard;

        float ring1 = fract(r * 2.0 - uTime * 0.45);
        float foam = smoothstep(0.28, 0.52, ring1) * (1.0 - smoothstep(0.56, 0.82, ring1));
        float mask = smoothstep(0.22, 0.36, r) * (1.0 - smoothstep(0.68, 0.96, r));

        float alpha = foam * mask * 0.52 * uIntensity;
        if (alpha < 0.015) discard;

        vec3 col = mix(vec3(0.45, 0.84, 0.80), vec3(0.84, 0.90, 0.88), 0.6);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    side: THREE.DoubleSide,
  });
}

// ============================================================================
// COVE MARKER PLACEMENT HELPER
// ============================================================================

interface CoveMarkerPlacement {
  cove: HiddenCoveDef;
  x: number;
  y: number;
  z: number;
  yaw: number;
  plinthHeight: number;
}

function resolveCoveMarkerPlacement(cove: HiddenCoveDef): CoveMarkerPlacement {
  // Prefer a nearby dry coastal ledge on the cove flank; otherwise anchor a weathered granite reef plinth in the flank water
  let bestDist = Infinity;
  let foundX = cove.x + 10.5;
  let foundZ = cove.z + 6.5;
  let foundY = WATER_LEVEL + 0.65;
  let onShore = false;

  for (let r = 8; r <= 18; r += 2) {
    for (let step = 0; step < 12; step++) {
      const a = (step / 12) * Math.PI * 2;
      const wx = cove.x + Math.cos(a) * r;
      const wz = cove.z + Math.sin(a) * r;
      const h = getTerrainHeight(wx, wz);
      if (h >= 0.45 && h <= 3.6 && r < bestDist) {
        bestDist = r;
        foundX = wx;
        foundZ = wz;
        foundY = h;
        onShore = true;
      }
    }
    if (onShore) break;
  }

  // Face lantern bracket toward the cove center
  const yaw = Math.atan2(cove.x - foundX, cove.z - foundZ);
  const seabedY = getTerrainHeight(foundX, foundZ);
  const plinthHeight = onShore
    ? Math.max(2.6, foundY - Math.min(seabedY, WATER_LEVEL - 1.5))
    : Math.max(6.5, foundY - Math.min(seabedY, -11.5));

  return {
    cove,
    x: foundX,
    y: foundY,
    z: foundZ,
    yaw,
    plinthHeight,
  };
}

// ============================================================================
// STATIC HAZARD SPLITS
// ============================================================================

const WHIRLPOOLS: ReadonlyArray<SeaWhirlpoolDef> = SEA_HAZARDS.filter(
  (h): h is SeaWhirlpoolDef => h.kind === 'whirlpool'
);

const FOG_BANKS: ReadonlyArray<SeaFogBankDef> = SEA_HAZARDS.filter(
  (h): h is SeaFogBankDef => h.kind === 'fog_bank'
);

// Fog curtain layer layout offsets (deterministic, zero runtime alloc)
const FOG_CURTAIN_LAYERS: ReadonlyArray<{
  dx: number;
  dz: number;
  y: number;
  rotY: number;
  widthMult: number;
  height: number;
  opacity: number;
}> = [
  { dx: 0, dz: 0, y: 4.8, rotY: 0.18, widthMult: 1.55, height: 11.0, opacity: 0.22 },
  { dx: 6.5, dz: -5.2, y: 5.6, rotY: 1.24, widthMult: 1.42, height: 12.2, opacity: 0.19 },
  { dx: -7.0, dz: 5.8, y: 4.4, rotY: 2.32, widthMult: 1.38, height: 10.4, opacity: 0.20 },
  { dx: 2.4, dz: 7.4, y: 6.2, rotY: -0.78, widthMult: 1.28, height: 11.4, opacity: 0.17 },
];

// ============================================================================
// MAIN SEA EVENTS 3D COMPONENT
// ============================================================================

export function SeaEvents(): React.JSX.Element {
  const claimedSeaSalvageIds = useGameStore((s) => s.claimedSeaSalvageIds);
  const discoveredCoveIds = useGameStore((s) => s.discoveredCoveIds);
  const seaGuardianCleared = useGameStore((s) => s.seaGuardianCleared);

  // Refs for per-frame wave bobbing & shader updates (zero allocations in useFrame)
  const salvageRefs = useRef<Array<THREE.Group | null>>([]);
  const salvageFlareRefs = useRef<Array<THREE.Group | null>>([]);
  const fogBankRefs = useRef<Array<THREE.Group | null>>([]);
  const guardianBuoyRef = useRef<THREE.Group | null>(null);
  const guardianBellPivotRef = useRef<THREE.Group | null>(null);
  const guardianResonanceRef = useRef<THREE.Mesh | null>(null);

  const covePlacements = useMemo(
    () => HIDDEN_COVES.map((cove) => resolveCoveMarkerPlacement(cove)),
    []
  );

  // Shared geometries & materials created once and fully disposed on unmount
  const resources = useMemo(() => {
    // --- Shared BD Materials (owned by SeaEvents -> disposed on unmount) ---
    const wetOakMat = createBdToonMaterial('#473526', {
      textureKind: 'wood',
      textureRepeat: [2, 2],
      rimColor: '#7a9598',
      rimStrength: 0.16,
    });
    const tarredWoodMat = createBdToonMaterial('#29201a', {
      textureKind: 'wood',
      textureRepeat: [2, 1],
      rimColor: '#667c80',
      rimStrength: 0.14,
    });
    const rustedIronMat = createBdToonMaterial('#2b3033', {
      textureKind: 'hatch',
      textureRepeat: 2,
      rimColor: '#83989e',
      rimStrength: 0.22,
    });
    const corkFloatMat = createBdToonMaterial('#6b553b', {
      textureKind: 'wood',
      textureRepeat: [2, 1],
      rimColor: '#8d9b94',
      rimStrength: 0.14,
    });
    const coastalGraniteMat = createBdToonMaterial('#535d61', {
      textureKind: 'granite',
      textureRepeat: [2, 3],
      rimColor: '#8ea4a8',
      rimStrength: 0.18,
    });
    const verdigrisBronzeMat = createBdToonMaterial('#4b6c61', {
      textureKind: 'hatch',
      textureRepeat: 2,
      emissive: '#183430',
      emissiveIntensity: 0.25,
      rimColor: '#98c7b8',
      rimStrength: 0.28,
    });
    const salvagedDarkMat = createBdToonMaterial('#202629', {
      textureKind: 'wood',
      textureRepeat: 1,
    });
    const paleLanternCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#7cf0e4'),
      fog: true,
    });
    const unlitLanternGlassMat = createBdToonMaterial('#283135', {
      textureKind: 'hatch',
      opacity: 0.85,
      transparent: true,
    });
    const litCoveLanternMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f5cd78'),
      fog: true,
    });
    const guardianActiveCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#66eae0'),
      fog: true,
    });
    const guardianClearedCoreMat = createBdToonMaterial('#354644', {
      textureKind: 'hatch',
    });

    // Cached global ink outline (do NOT dispose in cleanup)
    const inkOutlineMat = createInkOutlineMaterial('#090d10');

    // --- Custom ShaderMaterials (owned -> disposed on unmount) ---
    const whirlpoolMats = WHIRLPOOLS.map((w, idx) =>
      createWhirlpoolShaderMaterial(w.spinDir, idx * 2.17 + 0.7)
    );
    const salvageFlareMat = createLanternFlareShaderMaterial('#6be6da');
    const coveLanternFlareMat = createLanternFlareShaderMaterial('#f0be66');
    const guardianFlareMat = createLanternFlareShaderMaterial('#5ae2d4');
    const waterRippleMat = createWaterRippleShaderMaterial();
    const guardianResonanceMat = createBuoyResonanceShaderMaterial();

    const fogBankMats: THREE.ShaderMaterial[][] = FOG_BANKS.map((bank, bIdx) => {
      const mats: THREE.ShaderMaterial[] = FOG_CURTAIN_LAYERS.map((layer, lIdx) =>
        createMistShaderMaterial(
          bIdx * 5.3 + lIdx * 1.9 + bank.phase,
          layer.opacity,
          lIdx % 2 === 0 ? '#85989c' : '#73858a'
        )
      );
      // Low horizontal sea-skimming mist blanket
      mats.push(
        createMistShaderMaterial(bIdx * 7.1 + 3.4, 0.20, '#7d9095')
      );
      return mats;
    });

    // --- Shared Geometries (ZERO spheres; all disposed on unmount) ---
    // Salvage buoy & strapped chest
    const salvageFloatGeo = new THREE.CylinderGeometry(1.18, 1.04, 0.42, 8);
    const salvageChestGeo = new THREE.BoxGeometry(1.16, 0.72, 0.78);
    const salvageStrapGeo = new THREE.BoxGeometry(1.22, 0.76, 0.11);
    const salvageSparGeo = new THREE.CylinderGeometry(0.055, 0.085, 2.35, 6);
    const salvageCageGeo = new THREE.CylinderGeometry(0.24, 0.20, 0.42, 6, 1, true);
    const salvageCapGeo = new THREE.ConeGeometry(0.30, 0.24, 6);
    const salvageCrystalGeo = new THREE.OctahedronGeometry(0.14, 0);
    const salvageFlarePlaneGeo = new THREE.PlaneGeometry(1.35, 2.6);
    const salvageRippleGeo = new THREE.PlaneGeometry(5.2, 5.2);

    // Whirlpool & Fog plane (unit 1x1 scaled per instance)
    const unitPlaneGeo = new THREE.PlaneGeometry(1, 1);

    // Hidden cove coastal granite marker & hanging lantern post
    const coveBasePlinthGeo = new THREE.CylinderGeometry(1.15, 1.55, 1.0, 7);
    const covePillarGeo = new THREE.BoxGeometry(0.68, 2.75, 0.68);
    const coveCapGeo = new THREE.ConeGeometry(0.62, 0.55, 4);
    const coveArmGeo = new THREE.BoxGeometry(0.11, 0.11, 1.05);
    const coveBraceGeo = new THREE.BoxGeometry(0.09, 0.62, 0.09);
    const coveLanternBodyGeo = new THREE.CylinderGeometry(0.22, 0.18, 0.44, 6);
    const coveLanternRoofGeo = new THREE.ConeGeometry(0.30, 0.24, 6);
    const coveFlarePlaneGeo = new THREE.PlaneGeometry(1.5, 2.2);

    // Sea-Guardian Bell-Buoy
    const buoyPontoonGeo = new THREE.CylinderGeometry(2.2, 2.45, 1.15, 8);
    const buoySkirtGeo = new THREE.CylinderGeometry(2.38, 1.65, 1.45, 8);
    const buoyIronBandGeo = new THREE.CylinderGeometry(2.26, 2.32, 0.16, 8);
    const buoyLegGeo = new THREE.CylinderGeometry(0.09, 0.14, 4.15, 6);
    const buoyCrossBeamGeo = new THREE.BoxGeometry(2.4, 0.14, 0.14);
    const buoyTopCrownGeo = new THREE.CylinderGeometry(0.82, 0.96, 0.24, 8);
    const buoyFinialGeo = new THREE.ConeGeometry(0.28, 1.25, 6);
    const bellUpperGeo = new THREE.CylinderGeometry(0.34, 0.62, 0.78, 8);
    const bellSkirtGeo = new THREE.CylinderGeometry(0.62, 0.88, 0.42, 8);
    const bellClapperGeo = new THREE.CylinderGeometry(0.06, 0.11, 0.65, 6);
    const buoyResonancePlaneGeo = new THREE.PlaneGeometry(
      SEA_GUARDIAN_BUOY.interactRadius * 2.15,
      SEA_GUARDIAN_BUOY.interactRadius * 2.15
    );
    const buoyFlarePlaneGeo = new THREE.PlaneGeometry(2.6, 5.2);

    const ownedGeometries: THREE.BufferGeometry[] = [
      salvageFloatGeo,
      salvageChestGeo,
      salvageStrapGeo,
      salvageSparGeo,
      salvageCageGeo,
      salvageCapGeo,
      salvageCrystalGeo,
      salvageFlarePlaneGeo,
      salvageRippleGeo,
      unitPlaneGeo,
      coveBasePlinthGeo,
      covePillarGeo,
      coveCapGeo,
      coveArmGeo,
      coveBraceGeo,
      coveLanternBodyGeo,
      coveLanternRoofGeo,
      coveFlarePlaneGeo,
      buoyPontoonGeo,
      buoySkirtGeo,
      buoyIronBandGeo,
      buoyLegGeo,
      buoyCrossBeamGeo,
      buoyTopCrownGeo,
      buoyFinialGeo,
      bellUpperGeo,
      bellSkirtGeo,
      bellClapperGeo,
      buoyResonancePlaneGeo,
      buoyFlarePlaneGeo,
    ];

    const ownedMaterials: THREE.Material[] = [
      wetOakMat,
      tarredWoodMat,
      rustedIronMat,
      corkFloatMat,
      coastalGraniteMat,
      verdigrisBronzeMat,
      salvagedDarkMat,
      paleLanternCoreMat,
      unlitLanternGlassMat,
      litCoveLanternMat,
      guardianActiveCoreMat,
      guardianClearedCoreMat,
      salvageFlareMat,
      coveLanternFlareMat,
      guardianFlareMat,
      waterRippleMat,
      guardianResonanceMat,
      ...whirlpoolMats,
      ...fogBankMats.flat(),
    ];

    return {
      wetOakMat,
      tarredWoodMat,
      rustedIronMat,
      corkFloatMat,
      coastalGraniteMat,
      verdigrisBronzeMat,
      salvagedDarkMat,
      paleLanternCoreMat,
      unlitLanternGlassMat,
      litCoveLanternMat,
      guardianActiveCoreMat,
      guardianClearedCoreMat,
      inkOutlineMat,
      whirlpoolMats,
      salvageFlareMat,
      coveLanternFlareMat,
      guardianFlareMat,
      waterRippleMat,
      guardianResonanceMat,
      fogBankMats,
      salvageFloatGeo,
      salvageChestGeo,
      salvageStrapGeo,
      salvageSparGeo,
      salvageCageGeo,
      salvageCapGeo,
      salvageCrystalGeo,
      salvageFlarePlaneGeo,
      salvageRippleGeo,
      unitPlaneGeo,
      coveBasePlinthGeo,
      covePillarGeo,
      coveCapGeo,
      coveArmGeo,
      coveBraceGeo,
      coveLanternBodyGeo,
      coveLanternRoofGeo,
      coveFlarePlaneGeo,
      buoyPontoonGeo,
      buoySkirtGeo,
      buoyIronBandGeo,
      buoyLegGeo,
      buoyCrossBeamGeo,
      buoyTopCrownGeo,
      buoyFinialGeo,
      bellUpperGeo,
      bellSkirtGeo,
      bellClapperGeo,
      buoyResonancePlaneGeo,
      buoyFlarePlaneGeo,
      ownedGeometries,
      ownedMaterials,
    };
  }, []);

  // Full GPU disposal on unmount
  useEffect(() => {
    return () => {
      for (let i = 0; i < resources.ownedGeometries.length; i++) {
        resources.ownedGeometries[i].dispose();
      }
      for (let i = 0; i < resources.ownedMaterials.length; i++) {
        resources.ownedMaterials[i].dispose();
      }
    };
  }, [resources]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const store = useGameStore.getState();

    // Update shared shader time uniforms
    resources.salvageFlareMat.uniforms.uTime.value = t;
    resources.coveLanternFlareMat.uniforms.uTime.value = t;
    resources.guardianFlareMat.uniforms.uTime.value = t;
    resources.waterRippleMat.uniforms.uTime.value = t;
    resources.guardianResonanceMat.uniforms.uTime.value = t;
    resources.guardianResonanceMat.uniforms.uIntensity.value = store.seaGuardianCleared
      ? 0.0
      : 0.85 + 0.15 * Math.sin(t * 2.1);

    // 1. Salvage buoys / strapped chests bobbing gently on WATER_LEVEL
    for (let i = 0; i < SEA_SALVAGE_NODES.length; i++) {
      const node = SEA_SALVAGE_NODES[i];
      const grp = salvageRefs.current[i];
      if (!grp) continue;

      const claimed = store.claimedSeaSalvageIds.includes(node.id);
      const waveY = getWaveHeight(node.x, node.z, t);
      const bobPhase = t * 1.45 + node.seed * 0.13;
      const sinkOffset = claimed ? -0.42 : 0.04;

      grp.position.set(node.x, WATER_LEVEL + waveY + sinkOffset, node.z);
      grp.rotation.x = Math.sin(bobPhase) * (claimed ? 0.08 : 0.14);
      grp.rotation.z = Math.cos(bobPhase * 0.84) * (claimed ? 0.10 : 0.16);
      grp.rotation.y = (node.seed % 6.28) + Math.sin(t * 0.32 + i) * 0.12;

      const flareGrp = salvageFlareRefs.current[i];
      if (flareGrp) {
        flareGrp.rotation.y = t * 0.65 + i * 1.1;
      }
    }

    // 2. Spectral Whirlpools shader time
    for (let i = 0; i < resources.whirlpoolMats.length; i++) {
      resources.whirlpoolMats[i].uniforms.uTime.value = t;
    }

    // 3. Shifting Sea-Fog Banks animated via getFogBankPosition(hazard, elapsedTime)
    for (let i = 0; i < FOG_BANKS.length; i++) {
      const hazard = FOG_BANKS[i];
      const pos = getFogBankPosition(hazard, t);
      const grp = fogBankRefs.current[i];
      if (grp) {
        grp.position.set(pos.x, WATER_LEVEL, pos.z);
        grp.rotation.y = Math.sin(t * 0.07 + hazard.phase) * 0.28;
      }
      const mats = resources.fogBankMats[i];
      for (let m = 0; m < mats.length; m++) {
        mats[m].uniforms.uTime.value = t;
      }
    }

    // 4. Sea-Guardian Bell-Buoy storm bobbing, swaying bronze bell & resonance ring
    const buoyGrp = guardianBuoyRef.current;
    if (buoyGrp) {
      const bx = SEA_GUARDIAN_BUOY.x;
      const bz = SEA_GUARDIAN_BUOY.z;
      const waveY = getWaveHeight(bx, bz, t);
      const pitch = Math.sin(t * 1.15) * 0.14 + Math.cos(t * 0.62) * 0.06;
      const roll = Math.cos(t * 0.96) * 0.17;
      buoyGrp.position.set(bx, WATER_LEVEL + waveY + 0.08, bz);
      buoyGrp.rotation.set(pitch, Math.sin(t * 0.25) * 0.18, roll);

      const bellPivot = guardianBellPivotRef.current;
      if (bellPivot) {
        // Counter-swinging bronze bell lags slightly behind buoy roll for authentic heavy pendulum inertia
        const swingAmp = store.seaGuardianCleared ? 0.16 : 0.34;
        bellPivot.rotation.z = -roll * 1.35 + Math.sin(t * 2.1) * swingAmp;
        bellPivot.rotation.x = -pitch * 0.85 + Math.cos(t * 1.65) * (swingAmp * 0.55);
      }

      const resMesh = guardianResonanceRef.current;
      if (resMesh) {
        resMesh.visible = !store.seaGuardianCleared;
      }
    }
  });

  // 4 belfry tower leg transforms for the Sea-Guardian Bell-Buoy
  const buoyLegOffsets = useMemo(
    () => [
      { x: 1.15, z: 1.15, rx: 0.23, rz: -0.23 },
      { x: -1.15, z: 1.15, rx: 0.23, rz: 0.23 },
      { x: -1.15, z: -1.15, rx: -0.23, rz: 0.23 },
      { x: 1.15, z: -1.15, rx: -0.23, rz: -0.23 },
    ],
    []
  );

  return (
    <group name="v15-sea-events">
      {/* ================================================================
          1. SEA SALVAGE NODES (6 weathered Ys salvage buoys / chests)
         ================================================================ */}
      {SEA_SALVAGE_NODES.map((node, idx) => {
        const claimed = claimedSeaSalvageIds.includes(node.id);
        return (
          <group
            key={node.id}
            ref={(el) => {
              salvageRefs.current[idx] = el;
            }}
            position={[node.x, WATER_LEVEL, node.z]}
          >
            {/* Cork & dark-oak float collar */}
            <mesh
              geometry={resources.salvageFloatGeo}
              material={claimed ? resources.salvagedDarkMat : resources.corkFloatMat}
              position={[0, 0.02, 0]}
              castShadow
              receiveShadow
            />
            <mesh
              geometry={resources.salvageFloatGeo}
              material={resources.inkOutlineMat}
              position={[0, 0.02, 0]}
              scale={[1.05, 1.07, 1.05]}
            />

            {/* Strapped sunken Ys chest */}
            <mesh
              geometry={resources.salvageChestGeo}
              material={claimed ? resources.salvagedDarkMat : resources.wetOakMat}
              position={[0, 0.44, 0]}
              castShadow
              receiveShadow
            />
            <mesh
              geometry={resources.salvageChestGeo}
              material={resources.inkOutlineMat}
              position={[0, 0.44, 0]}
              scale={[1.045, 1.06, 1.06]}
            />
            {/* Rusted iron straps */}
            <mesh
              geometry={resources.salvageStrapGeo}
              material={resources.rustedIronMat}
              position={[0, 0.44, -0.24]}
            />
            <mesh
              geometry={resources.salvageStrapGeo}
              material={resources.rustedIronMat}
              position={[0, 0.44, 0.24]}
            />

            {/* Weathered spar mast & sea-lantern cage */}
            <mesh
              geometry={resources.salvageSparGeo}
              material={resources.tarredWoodMat}
              position={[0.42, 1.25, -0.18]}
              rotation={[0.06, 0, -0.09]}
              castShadow
            />
            <group position={[0.52, 2.38, -0.24]}>
              <mesh
                geometry={resources.salvageCageGeo}
                material={resources.rustedIronMat}
              />
              <mesh
                geometry={resources.salvageCapGeo}
                material={resources.rustedIronMat}
                position={[0, 0.30, 0]}
              />
              <mesh
                geometry={resources.salvageCrystalGeo}
                material={claimed ? resources.unlitLanternGlassMat : resources.paleLanternCoreMat}
              />

              {/* Pale sea-lantern flare (hidden once salvaged) */}
              {!claimed && (
                <group
                  ref={(el) => {
                    salvageFlareRefs.current[idx] = el;
                  }}
                >
                  <mesh
                    geometry={resources.salvageFlarePlaneGeo}
                    material={resources.salvageFlareMat}
                    position={[0, 0.45, 0]}
                  />
                  <mesh
                    geometry={resources.salvageFlarePlaneGeo}
                    material={resources.salvageFlareMat}
                    position={[0, 0.45, 0]}
                    rotation={[0, Math.PI * 0.5, 0]}
                  />
                </group>
              )}
            </group>

            {/* Water-surface foam ripple ring when unclaimed */}
            {!claimed && (
              <mesh
                geometry={resources.salvageRippleGeo}
                material={resources.waterRippleMat}
                position={[0, 0.08, 0]}
                rotation={[-Math.PI * 0.5, 0, 0]}
              />
            )}
          </group>
        );
      })}

      {/* ================================================================
          2. SPECTRAL WHIRLPOOLS (4 rotating ink & foam vortex planes)
         ================================================================ */}
      {WHIRLPOOLS.map((whirlpool, idx) => (
        <mesh
          key={whirlpool.id}
          geometry={resources.unitPlaneGeo}
          material={resources.whirlpoolMats[idx]}
          position={[whirlpool.x, WATER_LEVEL + 0.06, whirlpool.z]}
          rotation={[-Math.PI * 0.5, 0, 0]}
          scale={[whirlpool.radius * 2.1, whirlpool.radius * 2.1, 1]}
          renderOrder={2}
        />
      ))}

      {/* ================================================================
          3. SHIFTING SEA-FOG BANKS (3 layered low-opacity BD mist banks)
         ================================================================ */}
      {FOG_BANKS.map((bank, bIdx) => (
        <group
          key={bank.id}
          ref={(el) => {
            fogBankRefs.current[bIdx] = el;
          }}
          position={[bank.x, WATER_LEVEL, bank.z]}
        >
          {FOG_CURTAIN_LAYERS.map((layer, lIdx) => (
            <mesh
              key={`${bank.id}-layer-${lIdx}`}
              geometry={resources.unitPlaneGeo}
              material={resources.fogBankMats[bIdx][lIdx]}
              position={[layer.dx, layer.y, layer.dz]}
              rotation={[0, layer.rotY, 0]}
              scale={[bank.radius * layer.widthMult, layer.height, 1]}
              renderOrder={3}
            />
          ))}
          {/* Low horizontal sea-skimming mist blanket */}
          <mesh
            geometry={resources.unitPlaneGeo}
            material={resources.fogBankMats[bIdx][FOG_CURTAIN_LAYERS.length]}
            position={[0, 0.35, 0]}
            rotation={[-Math.PI * 0.5, 0, 0]}
            scale={[bank.radius * 1.85, bank.radius * 1.85, 1]}
            renderOrder={3}
          />
        </group>
      ))}

      {/* ================================================================
          4. HIDDEN COVES (2 coastal stone markers / lantern posts)
         ================================================================ */}
      {covePlacements.map((entry) => {
        const discovered = discoveredCoveIds.includes(entry.cove.id);
        return (
          <group
            key={entry.cove.id}
            position={[entry.x, entry.y, entry.z]}
            rotation={[0, entry.yaw, 0]}
          >
            {/* Deeply grounded coastal granite plinth */}
            <mesh
              geometry={resources.coveBasePlinthGeo}
              material={resources.coastalGraniteMat}
              position={[0, -entry.plinthHeight * 0.5 + 0.35, 0]}
              scale={[1, entry.plinthHeight, 1]}
              castShadow
              receiveShadow
            />
            {/* Weathered Breton stone marker pillar */}
            <mesh
              geometry={resources.covePillarGeo}
              material={resources.coastalGraniteMat}
              position={[0, 1.55, 0]}
              castShadow
              receiveShadow
            />
            <mesh
              geometry={resources.covePillarGeo}
              material={resources.inkOutlineMat}
              position={[0, 1.55, 0]}
              scale={[1.07, 1.03, 1.07]}
            />
            <mesh
              geometry={resources.coveCapGeo}
              material={resources.coastalGraniteMat}
              position={[0, 3.16, 0]}
              rotation={[0, Math.PI * 0.25, 0]}
              castShadow
            />

            {/* Corroded iron lantern bracket */}
            <mesh
              geometry={resources.coveArmGeo}
              material={resources.rustedIronMat}
              position={[0, 2.68, 0.58]}
            />
            <mesh
              geometry={resources.coveBraceGeo}
              material={resources.rustedIronMat}
              position={[0, 2.38, 0.42]}
              rotation={[0.62, 0, 0]}
            />

            {/* Hanging coastal lantern */}
            <group position={[0, 2.26, 1.0]}>
              <mesh
                geometry={resources.coveLanternRoofGeo}
                material={resources.rustedIronMat}
                position={[0, 0.28, 0]}
              />
              <mesh
                geometry={resources.coveLanternBodyGeo}
                material={discovered ? resources.litCoveLanternMat : resources.unlitLanternGlassMat}
              />
              <mesh
                geometry={resources.coveLanternBodyGeo}
                material={resources.inkOutlineMat}
                scale={[1.14, 1.06, 1.14]}
              />

              {/* Soft golden-amber cove beacon ignites once discovered */}
              {discovered && (
                <>
                  <mesh
                    geometry={resources.coveFlarePlaneGeo}
                    material={resources.coveLanternFlareMat}
                  />
                  <mesh
                    geometry={resources.coveFlarePlaneGeo}
                    material={resources.coveLanternFlareMat}
                    rotation={[0, Math.PI * 0.5, 0]}
                  />
                  <pointLight
                    color="#f2c46d"
                    intensity={2.2}
                    distance={22}
                    decay={2}
                  />
                </>
              )}
            </group>
          </group>
        );
      })}

      {/* ================================================================
          5. SEA-GUARDIAN BELL-BUOY (Bouée-Cloche de la Vigie d'Ys)
         ================================================================ */}
      <group
        ref={guardianBuoyRef}
        position={[SEA_GUARDIAN_BUOY.x, WATER_LEVEL, SEA_GUARDIAN_BUOY.z]}
      >
        {/* Heavy corroded oak float pontoon & submerged hull skirt */}
        <mesh
          geometry={resources.buoyPontoonGeo}
          material={resources.tarredWoodMat}
          position={[0, 0.12, 0]}
          castShadow
          receiveShadow
        />
        <mesh
          geometry={resources.buoyPontoonGeo}
          material={resources.inkOutlineMat}
          position={[0, 0.12, 0]}
          scale={[1.035, 1.06, 1.035]}
        />
        <mesh
          geometry={resources.buoySkirtGeo}
          material={resources.rustedIronMat}
          position={[0, -0.88, 0]}
        />
        <mesh
          geometry={resources.buoyIronBandGeo}
          material={resources.rustedIronMat}
          position={[0, 0.42, 0]}
        />
        <mesh
          geometry={resources.buoyIronBandGeo}
          material={resources.rustedIronMat}
          position={[0, -0.16, 0]}
        />

        {/* 4-legged corroded timber & iron belfry tower */}
        {buoyLegOffsets.map((leg, i) => (
          <group key={`buoy-leg-${i}`}>
            <mesh
              geometry={resources.buoyLegGeo}
              material={resources.wetOakMat}
              position={[leg.x, 2.45, leg.z]}
              rotation={[leg.rx, 0, leg.rz]}
              castShadow
            />
            <mesh
              geometry={resources.buoyLegGeo}
              material={resources.inkOutlineMat}
              position={[leg.x, 2.45, leg.z]}
              rotation={[leg.rx, 0, leg.rz]}
              scale={[1.18, 1.01, 1.18]}
            />
          </group>
        ))}

        {/* Horizontal belfry cross-braces */}
        <mesh
          geometry={resources.buoyCrossBeamGeo}
          material={resources.rustedIronMat}
          position={[0, 1.95, 1.25]}
        />
        <mesh
          geometry={resources.buoyCrossBeamGeo}
          material={resources.rustedIronMat}
          position={[0, 1.95, -1.25]}
        />
        <mesh
          geometry={resources.buoyCrossBeamGeo}
          material={resources.rustedIronMat}
          position={[1.25, 1.95, 0]}
          rotation={[0, Math.PI * 0.5, 0]}
        />
        <mesh
          geometry={resources.buoyCrossBeamGeo}
          material={resources.rustedIronMat}
          position={[-1.25, 1.95, 0]}
          rotation={[0, Math.PI * 0.5, 0]}
        />

        {/* Crown yoke & weather-spire finial */}
        <mesh
          geometry={resources.buoyTopCrownGeo}
          material={resources.rustedIronMat}
          position={[0, 4.42, 0]}
          castShadow
        />
        <mesh
          geometry={resources.buoyFinialGeo}
          material={resources.verdigrisBronzeMat}
          position={[0, 5.15, 0]}
          castShadow
        />
        <mesh
          geometry={resources.salvageCrystalGeo}
          material={
            seaGuardianCleared
              ? resources.guardianClearedCoreMat
              : resources.guardianActiveCoreMat
          }
          position={[0, 5.82, 0]}
          scale={[1.4, 1.9, 1.4]}
        />

        {/* Swaying verdigris bronze bell suspended inside the belfry */}
        <group ref={guardianBellPivotRef} position={[0, 4.18, 0]}>
          <mesh
            geometry={resources.bellUpperGeo}
            material={resources.verdigrisBronzeMat}
            position={[0, -0.55, 0]}
            castShadow
          />
          <mesh
            geometry={resources.bellUpperGeo}
            material={resources.inkOutlineMat}
            position={[0, -0.55, 0]}
            scale={[1.07, 1.04, 1.07]}
          />
          <mesh
            geometry={resources.bellSkirtGeo}
            material={resources.verdigrisBronzeMat}
            position={[0, -1.12, 0]}
            castShadow
          />
          <mesh
            geometry={resources.bellSkirtGeo}
            material={resources.inkOutlineMat}
            position={[0, -1.12, 0]}
            scale={[1.06, 1.05, 1.06]}
          />
          <mesh
            geometry={resources.bellClapperGeo}
            material={resources.rustedIronMat}
            position={[0, -1.25, 0]}
          />
        </group>

        {/* Eerie teal-amber flare when Sea Guardian is active */}
        {!seaGuardianCleared && (
          <>
            <mesh
              geometry={resources.buoyFlarePlaneGeo}
              material={resources.guardianFlareMat}
              position={[0, 3.6, 0]}
            />
            <mesh
              geometry={resources.buoyFlarePlaneGeo}
              material={resources.guardianFlareMat}
              position={[0, 3.6, 0]}
              rotation={[0, Math.PI * 0.5, 0]}
            />
          </>
        )}
      </group>

      {/* Flush-with-water eerie teal-amber resonance ring around the Sea-Guardian Bell-Buoy */}
      <mesh
        ref={guardianResonanceRef}
        geometry={resources.buoyResonancePlaneGeo}
        material={resources.guardianResonanceMat}
        position={[SEA_GUARDIAN_BUOY.x, WATER_LEVEL + 0.08, SEA_GUARDIAN_BUOY.z]}
        rotation={[-Math.PI * 0.5, 0, 0]}
        visible={!seaGuardianCleared}
        renderOrder={2}
      />
    </group>
  );
}
