import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useGameStore } from '../../state/gameStore';

/**
 * V7 PBR-Calibrated Franco-Belgian Dip-Pen & Painterly Bloom Post-Processing Pass:
 * - Tuned for high-poly Blender SubSurf PBR-Ink SkinnedMesh characters + dense foliage:
 *   crisp outer silhouette & major armor/hood contours via 0.70px log-depth Sobel,
 *   specular-aware restrained luminance creases (zero muddy noise on smooth faces/cloth/metal!),
 *   delicate broken-stroke pen cross-hatching in deep shadows, and refined soft selective bloom
 *   that makes lanterns & runes glow gracefully without washing out characters.
 * - Supports `graphicsQuality` ('low' skips 9-tap bloom + 1.0 DPR; 'medium' 1.35 DPR; 'high' 1.75 DPR).
 */
export const BdPostProcess: React.FC = () => {
  const { gl, scene, camera, size, viewport } = useThree();
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);

  const { renderTarget, postScene, postCamera, postMaterial, quadGeometry } = useMemo(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const width = Math.max(2, Math.floor(size.width * dpr));
    const height = Math.max(2, Math.floor(size.height * dpr));

    const depthTexture = new THREE.DepthTexture(width, height);
    depthTexture.format = THREE.DepthFormat;
    depthTexture.type = gl.capabilities.isWebGL2
      ? THREE.UnsignedIntType
      : THREE.UnsignedShortType;
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;

    const target = new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: gl.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
    });
    target.depthTexture = depthTexture;

    const pScene = new THREE.Scene();
    const pCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const qGeom = new THREE.PlaneGeometry(2, 2);

    const pMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: target.texture },
        tDepth: { value: depthTexture },
        uResolution: { value: new THREE.Vector2(width, height) },
        uCameraNear: { value: (camera as THREE.PerspectiveCamera).near ?? 0.2 },
        uCameraFar: { value: (camera as THREE.PerspectiveCamera).far ?? 220 },
        uExposure: { value: gl.toneMappingExposure || 1.0 },
        uBloomStrength: { value: 0.36 },
        uInkColor: { value: new THREE.Color('#0b0f11') },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform vec2 uResolution;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform float uExposure;
        uniform float uBloomStrength;
        uniform vec3 uInkColor;

        varying vec2 vUv;

        float readLinearDepth(vec2 uv) {
          float z = texture2D(tDepth, uv).x;
          float zNdc = z * 2.0 - 1.0;
          return (2.0 * uCameraNear * uCameraFar) /
            max(0.0001, (uCameraFar + uCameraNear - zNdc * (uCameraFar - uCameraNear)));
        }

        vec3 acesFilmic(vec3 x) {
          const float a = 2.51;
          const float b = 0.03;
          const float c = 2.43;
          const float d = 0.59;
          const float e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        vec3 linearToSrgb(vec3 c) {
          vec3 lo = c * 12.92;
          vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
          return mix(lo, hi, step(vec3(0.0031308), c));
        }

        float getLuma(vec2 uv) {
          vec3 hdr = texture2D(tDiffuse, uv).rgb * uExposure;
          vec3 tm = hdr / (hdr + vec3(1.0));
          return dot(tm, vec3(0.299, 0.587, 0.114));
        }

        // Refined selective bloom: triggers cleanly on bright emissive lanterns/braziers/runes, never warm leather/skin
        vec3 extractSelectiveBloom(vec2 uv) {
          vec3 hdr = texture2D(tDiffuse, uv).rgb * uExposure;
          float peak = max(hdr.r, max(hdr.g, hdr.b));
          float warmBias = smoothstep(0.24, 0.68, hdr.r - hdr.b);
          float cyanBias = smoothstep(0.12, 0.45, max(hdr.g, hdr.b) - hdr.r);
          float chromaBoost = max(warmBias, cyanBias);
          float thresh = mix(1.14, 0.72, chromaBoost);
          float weight = smoothstep(thresh, thresh + 0.65, peak);
          return min(hdr, vec3(1.85)) * weight * (0.50 + chromaBoost * 0.62);
        }

        float hash21(vec2 p) {
          p = fract(p * vec2(234.34, 435.345));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float paperNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        void main() {
          vec2 invRes = 1.0 / max(uResolution, vec2(1.0));
          // Silky-fine 0.70px dip-pen step tailored for high-poly SubSurf characters & dense foliage
          vec2 texel = invRes * 0.70;

          vec3 hdrColor = texture2D(tDiffuse, vUv).rgb * uExposure;
          float centerDepth = readLinearDepth(vUv);

          // Tighter continuous 13-tap 3-ring circular Gaussian bloom (weights sum to 1.00; bypassed on 'low')
          if (uBloomStrength > 0.01) {
            vec2 r0 = invRes * 1.35;
            vec2 r1 = invRes * 2.55;
            vec2 r2 = invRes * 4.50;
            const float diag = 0.70710678;
            vec3 bloomAccum = extractSelectiveBloom(vUv) * 0.24;
            bloomAccum += extractSelectiveBloom(vUv + vec2( r0.x * diag,  r0.y * diag)) * 0.075;
            bloomAccum += extractSelectiveBloom(vUv + vec2(-r0.x * diag,  r0.y * diag)) * 0.075;
            bloomAccum += extractSelectiveBloom(vUv + vec2( r0.x * diag, -r0.y * diag)) * 0.075;
            bloomAccum += extractSelectiveBloom(vUv + vec2(-r0.x * diag, -r0.y * diag)) * 0.075;
            bloomAccum += extractSelectiveBloom(vUv + vec2( r1.x,  0.0 )) * 0.065;
            bloomAccum += extractSelectiveBloom(vUv + vec2(-r1.x,  0.0 )) * 0.065;
            bloomAccum += extractSelectiveBloom(vUv + vec2( 0.0,   r1.y)) * 0.065;
            bloomAccum += extractSelectiveBloom(vUv + vec2( 0.0,  -r1.y)) * 0.065;
            bloomAccum += extractSelectiveBloom(vUv + vec2( r2.x * diag,  r2.y * diag)) * 0.05;
            bloomAccum += extractSelectiveBloom(vUv + vec2(-r2.x * diag,  r2.y * diag)) * 0.05;
            bloomAccum += extractSelectiveBloom(vUv + vec2( r2.x * diag, -r2.y * diag)) * 0.05;
            bloomAccum += extractSelectiveBloom(vUv + vec2(-r2.x * diag, -r2.y * diag)) * 0.05;
            hdrColor += bloomAccum * uBloomStrength;
          }

          // 3x3 Sobel on log-depth for crisp outer silhouettes & major hood/armor edges
          float dTL = log(readLinearDepth(vUv + texel * vec2(-1.0,  1.0)) + 1.0);
          float dTC = log(readLinearDepth(vUv + texel * vec2( 0.0,  1.0)) + 1.0);
          float dTR = log(readLinearDepth(vUv + texel * vec2( 1.0,  1.0)) + 1.0);
          float dML = log(readLinearDepth(vUv + texel * vec2(-1.0,  0.0)) + 1.0);
          float dMR = log(readLinearDepth(vUv + texel * vec2( 1.0,  0.0)) + 1.0);
          float dBL = log(readLinearDepth(vUv + texel * vec2(-1.0, -1.0)) + 1.0);
          float dBC = log(readLinearDepth(vUv + texel * vec2( 0.0, -1.0)) + 1.0);
          float dBR = log(readLinearDepth(vUv + texel * vec2( 1.0, -1.0)) + 1.0);

          float gxD = -dTL - 2.0 * dML - dBL + dTR + 2.0 * dMR + dBR;
          float gyD = -dTL - 2.0 * dTC - dTR + dBL + 2.0 * dBC + dBR;
          float depthGrad = sqrt(gxD * gxD + gyD * gyD);

          float fogEdgeFade = 1.0 - smoothstep(20.0, 86.0, centerDepth);
          float nearWeight = mix(0.64, 1.0, 1.0 - smoothstep(3.5, 24.0, centerDepth));
          float depthEdge = smoothstep(0.25, 0.64, depthGrad) * fogEdgeFade * nearWeight;

          // Specular-aware restrained luminance creases (guards 5-tap cross around glowing mask eyes & glints!)
          float lCenter = getLuma(vUv);
          float lTL = getLuma(vUv + texel * vec2(-1.0,  1.0));
          float lTC = getLuma(vUv + texel * vec2( 0.0,  1.0));
          float lTR = getLuma(vUv + texel * vec2( 1.0,  1.0));
          float lML = getLuma(vUv + texel * vec2(-1.0,  0.0));
          float lMR = getLuma(vUv + texel * vec2( 1.0,  0.0));
          float lBL = getLuma(vUv + texel * vec2(-1.0, -1.0));
          float lBC = getLuma(vUv + texel * vec2( 0.0, -1.0));
          float lBR = getLuma(vUv + texel * vec2( 1.0, -1.0));

          float gxL = -lTL - 2.0 * lML - lBL + lTR + 2.0 * lMR + lBR;
          float gyL = -lTL - 2.0 * lTC - lTR + lBL + 2.0 * lBC + lBR;
          float lumaGrad = sqrt(gxL * gxL + gyL * gyL);

          float notSky = 1.0 - smoothstep(uCameraFar * 0.45, uCameraFar * 0.68, centerDepth);
          float lMaxCross = max(lCenter, max(max(lML, lMR), max(lTC, lBC)));
          float specGuard = 1.0 - smoothstep(0.48, 0.78, lMaxCross);
          float lumaEdge = smoothstep(0.46, 0.92, lumaGrad) * notSky * fogEdgeFade * specGuard * 0.24;

          float inkMask = clamp(max(depthEdge * 0.64, lumaEdge), 0.0, 0.66);

          vec3 srgb = linearToSrgb(acesFilmic(hdrColor));
          float lum = dot(srgb, vec3(0.299, 0.587, 0.114));

          float warmAmberMask = smoothstep(0.10, 0.28, srgb.r - srgb.b) * smoothstep(0.28, 0.72, srgb.r);
          float spectralCyanMask = smoothstep(0.06, 0.22, max(srgb.g, srgb.b) - srgb.r) * smoothstep(0.16, 0.55, max(srgb.g, srgb.b));
          float accentProtect = clamp(warmAmberMask + spectralCyanMask, 0.0, 1.0);

          float satFactor = mix(0.82, 1.06, accentProtect);
          srgb = clamp(mix(vec3(lum), srgb, satFactor), 0.0, 1.0);

          float shadowMask = 1.0 - smoothstep(0.0, 0.44, lum);
          vec3 ironSlateLift = vec3(0.016, 0.022, 0.028) * shadowMask;
          srgb = clamp(srgb + ironSlateLift, 0.0, 1.0);

          srgb += vec3(0.036, 0.015, -0.012) * warmAmberMask * smoothstep(0.36, 0.88, lum);
          srgb = clamp(srgb, 0.0, 1.0);

          // Delicate organic broken-stroke dip-pen cross-hatching strictly in deep shadow crevices
          vec2 px = gl_FragCoord.xy;
          float organicJitter = (paperNoise(px * 0.05) - 0.5) * 1.5;
          float strokeBreak = smoothstep(0.28, 0.68, paperNoise(px * 0.025 + vec2(3.7, 9.2)));
          float diagA = (px.x * 0.76 + px.y * 0.65) + organicJitter;
          float diagB = (px.x * 0.62 - px.y * 0.78) - organicJitter;

          float lineA = 1.0 - smoothstep(0.16, 0.38, abs(fract(diagA / 6.2) - 0.5) * 2.0);
          float lineB = 1.0 - smoothstep(0.14, 0.36, abs(fract(diagB / 7.0) - 0.5) * 2.0);

          float hatchDepthFade = notSky * (1.0 - smoothstep(14.0, 56.0, centerDepth));
          float shadowBand1 = 1.0 - smoothstep(0.10, 0.24, lum);
          float shadowBand2 = 1.0 - smoothstep(0.04, 0.13, lum);
          float penHatch = clamp(lineA * shadowBand1 * 0.70 + lineB * shadowBand2 * 0.48, 0.0, 1.0);
          penHatch *= hatchDepthFade * (0.45 + 0.55 * strokeBreak) * (1.0 - accentProtect * 0.90);

          vec3 inkSrgb = linearToSrgb(uInkColor);
          float combinedInk = clamp(max(inkMask * (1.0 - accentProtect * 0.45), penHatch * 0.19), 0.0, 0.68);
          srgb = mix(srgb, inkSrgb, combinedInk);

          vec2 paperCoord = px * 0.30;
          float grain = (paperNoise(paperCoord) * 0.65 + paperNoise(paperCoord * 2.15 + vec2(17.3, 9.1)) * 0.35 - 0.5);
          float midMask = smoothstep(0.05, 0.30, lum) * (1.0 - smoothstep(0.75, 0.96, lum));
          srgb = clamp(srgb + grain * 0.020 * midMask, 0.0, 1.0);

          vec2 vigUv = vUv * 2.0 - 1.0;
          float vig = 1.0 - smoothstep(0.48, 1.36, length(vigUv * vec2(0.90, 1.02))) * 0.20;
          srgb *= vig;

          gl_FragColor = vec4(srgb, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    const quad = new THREE.Mesh(qGeom, pMat);
    quad.frustumCulled = false;
    pScene.add(quad);

    return {
      renderTarget: target,
      postScene: pScene,
      postCamera: pCamera,
      postMaterial: pMat,
      quadGeometry: qGeom,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl]);

  useEffect(() => {
    const maxDpr = graphicsQuality === 'low' ? 1.0 : graphicsQuality === 'medium' ? 1.35 : 1.75;
    const dpr = Math.min(viewport.dpr || 1, maxDpr);
    const width = Math.max(2, Math.floor(size.width * dpr));
    const height = Math.max(2, Math.floor(size.height * dpr));
    renderTarget.setSize(width, height);
    postMaterial.uniforms.uResolution.value.set(width, height);
    postMaterial.uniforms.uBloomStrength.value =
      graphicsQuality === 'low' ? 0.0 : graphicsQuality === 'medium' ? 0.26 : 0.36;
  }, [size.width, size.height, viewport.dpr, graphicsQuality, renderTarget, postMaterial]);

  useEffect(() => {
    return () => {
      renderTarget.depthTexture?.dispose();
      renderTarget.dispose();
      quadGeometry.dispose();
      postMaterial.dispose();
    };
  }, [renderTarget, quadGeometry, postMaterial]);

  useFrame((state) => {
    const persp = state.camera as THREE.PerspectiveCamera;
    if (persp.near !== undefined) {
      postMaterial.uniforms.uCameraNear.value = persp.near;
      postMaterial.uniforms.uCameraFar.value = persp.far;
    }
    postMaterial.uniforms.uExposure.value = state.gl.toneMappingExposure || 1.0;

    const prevTarget = state.gl.getRenderTarget();
    state.gl.setRenderTarget(renderTarget);
    state.gl.clear();
    state.gl.render(state.scene, state.camera);

    state.gl.setRenderTarget(prevTarget);
    state.gl.render(postScene, postCamera);
  }, 1);

  return null;
};

export default BdPostProcess;
