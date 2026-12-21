import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';

/**
 * V4 Painterly Bloom + Franco-Belgian Dip-Pen & Dark Gouache Post-Processing Pass (pure Three.js):
 * - Selective 9-tap circular painterly bloom extracting bright warm amber lanterns/firelight
 *   and luminous spectral cyan runes / FF7 spell bursts for genuine atmospheric glow in rain mist
 * - Fine, delicate, variable-weight charcoal dip-pen ink outlines (#0b0f11) fading cleanly with fog
 * - Screen-space diagonal pen cross-hatching in shadows (luminance < 0.34)
 * - Bleach-bypass dark-fantasy color grading with gentle cool iron-slate shadow lift,
 *   delicate cold-press watercolor paper grain, and moody graphic-novel border vignette
 */
export const BdPostProcess: React.FC = () => {
  const { gl, scene, camera, size, viewport } = useThree();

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

        // Extract bright warm lantern/brazier amber and spectral cyan rune/spell HDR pixels for selective bloom
        vec3 extractSelectiveBloom(vec2 uv) {
          vec3 hdr = texture2D(tDiffuse, uv).rgb * uExposure;
          float peak = max(hdr.r, max(hdr.g, hdr.b));
          float warmBias = smoothstep(0.14, 0.55, hdr.r - hdr.b);
          float cyanBias = smoothstep(0.10, 0.45, min(hdr.g, hdr.b) - hdr.r);
          float chromaBoost = max(warmBias, cyanBias);
          float thresh = mix(1.05, 0.58, chromaBoost);
          float weight = smoothstep(thresh, thresh + 0.65, peak);
          // Clamp bloom input gently so ultra-hot VFX never washes out the whole frame
          return min(hdr, vec3(2.8)) * weight * (0.55 + chromaBoost * 0.65);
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
          // Fine sub-pixel pen sampling step (0.78px) for delicate Franco-Belgian dip-pen linework
          vec2 texel = invRes * 0.78;

          vec3 hdrColor = texture2D(tDiffuse, vUv).rgb * uExposure;
          float centerDepth = readLinearDepth(vUv);

          // Selective 9-tap circular painterly bloom (2 concentric rings for soft atmospheric rain-mist halo)
          vec2 r1 = invRes * 3.8;
          vec2 r2 = invRes * 8.2;
          vec3 bloomAccum = extractSelectiveBloom(vUv) * 0.22;
          bloomAccum += extractSelectiveBloom(vUv + vec2( r1.x,  0.0 )) * 0.11;
          bloomAccum += extractSelectiveBloom(vUv + vec2(-r1.x,  0.0 )) * 0.11;
          bloomAccum += extractSelectiveBloom(vUv + vec2( 0.0,   r1.y)) * 0.11;
          bloomAccum += extractSelectiveBloom(vUv + vec2( 0.0,  -r1.y)) * 0.11;
          bloomAccum += extractSelectiveBloom(vUv + vec2( r2.x * 0.71,  r2.y * 0.71)) * 0.085;
          bloomAccum += extractSelectiveBloom(vUv + vec2(-r2.x * 0.71,  r2.y * 0.71)) * 0.085;
          bloomAccum += extractSelectiveBloom(vUv + vec2( r2.x * 0.71, -r2.y * 0.71)) * 0.085;
          bloomAccum += extractSelectiveBloom(vUv + vec2(-r2.x * 0.71, -r2.y * 0.71)) * 0.085;

          hdrColor += bloomAccum * 0.42;

          // 3x3 Sobel on log-depth for fine variable-weight pen silhouettes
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

          float fogEdgeFade = 1.0 - smoothstep(18.0, 82.0, centerDepth);
          float nearWeight = mix(0.68, 1.0, 1.0 - smoothstep(4.0, 26.0, centerDepth));
          float depthEdge = smoothstep(0.18, 0.56, depthGrad) * fogEdgeFade * nearWeight;

          // 3x3 Sobel on luminance for delicate architectural, cloth & rock fissure pen creases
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
          float lumaEdge = smoothstep(0.32, 0.78, lumaGrad) * notSky * fogEdgeFade * 0.42;

          float inkMask = clamp(max(depthEdge * 0.70, lumaEdge), 0.0, 0.72);

          // ACES Filmic tone mapping + linear -> sRGB
          vec3 srgb = linearToSrgb(acesFilmic(hdrColor));
          float lum = dot(srgb, vec3(0.299, 0.587, 0.114));

          // Bleach-bypass dark-fantasy color grading: preserve warm amber lanterns & cold cyan runes
          float warmAmberMask = smoothstep(0.08, 0.26, srgb.r - srgb.b) * smoothstep(0.24, 0.68, srgb.r);
          float spectralCyanMask = smoothstep(0.06, 0.22, min(srgb.g, srgb.b) - srgb.r) * smoothstep(0.16, 0.55, srgb.g);
          float accentProtect = clamp(warmAmberMask + spectralCyanMask, 0.0, 1.0);

          float satFactor = mix(0.78, 1.08, accentProtect);
          srgb = clamp(mix(vec3(lum), srgb, satFactor), 0.0, 1.0);

          // Gentle cool iron-slate shadow lift (prevents black-on-black crushing)
          float shadowMask = 1.0 - smoothstep(0.0, 0.48, lum);
          vec3 ironSlateLift = vec3(0.020, 0.026, 0.032) * shadowMask;
          srgb = clamp(srgb + ironSlateLift, 0.0, 1.0);

          srgb += vec3(0.045, 0.018, -0.015) * warmAmberMask * smoothstep(0.32, 0.85, lum);
          srgb = clamp(srgb, 0.0, 1.0);

          // Screen-space Franco-Belgian diagonal pen cross-hatching in shadows (lum < 0.34)
          vec2 px = gl_FragCoord.xy;
          float organicJitter = (paperNoise(px * 0.045) - 0.5) * 1.4;
          float diagA = (px.x * 0.76 + px.y * 0.65) + organicJitter;
          float diagB = (px.x * 0.62 - px.y * 0.78) - organicJitter;

          float lineA = 1.0 - smoothstep(0.18, 0.42, abs(fract(diagA / 5.8) - 0.5) * 2.0);
          float lineB = 1.0 - smoothstep(0.16, 0.38, abs(fract(diagB / 6.6) - 0.5) * 2.0);

          float hatchDepthFade = notSky * (1.0 - smoothstep(14.0, 68.0, centerDepth));
          float shadowBand1 = smoothstep(0.34, 0.16, lum);
          float shadowBand2 = smoothstep(0.20, 0.07, lum);
          float penHatch = clamp(lineA * shadowBand1 * 0.78 + lineB * shadowBand2 * 0.56, 0.0, 1.0);
          penHatch *= hatchDepthFade * (1.0 - accentProtect * 0.88);

          vec3 inkSrgb = linearToSrgb(uInkColor);
          float combinedInk = clamp(max(inkMask * (1.0 - accentProtect * 0.45), penHatch * 0.26), 0.0, 0.74);
          srgb = mix(srgb, inkSrgb, combinedInk);

          // Delicate cold-press watercolor paper grain
          vec2 paperCoord = px * 0.30;
          float grain = (paperNoise(paperCoord) * 0.65 + paperNoise(paperCoord * 2.15 + vec2(17.3, 9.1)) * 0.35 - 0.5);
          float midMask = smoothstep(0.05, 0.30, lum) * (1.0 - smoothstep(0.75, 0.96, lum));
          srgb = clamp(srgb + grain * 0.024 * midMask, 0.0, 1.0);

          // Moody dark-fantasy graphic novel vignette
          vec2 vigUv = vUv * 2.0 - 1.0;
          float vig = 1.0 - smoothstep(0.46, 1.35, length(vigUv * vec2(0.90, 1.02))) * 0.22;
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
    const dpr = Math.min(viewport.dpr || 1, 1.75);
    const width = Math.max(2, Math.floor(size.width * dpr));
    const height = Math.max(2, Math.floor(size.height * dpr));
    renderTarget.setSize(width, height);
    postMaterial.uniforms.uResolution.value.set(width, height);
  }, [size.width, size.height, viewport.dpr, renderTarget, postMaterial]);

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
