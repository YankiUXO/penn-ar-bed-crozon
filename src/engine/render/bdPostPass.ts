import * as THREE from 'three';

// ============================================================================
// PENN-AR-BED V2 — UNIFIED BD POST-PROCESSING PASS (Phase 1.3 Enhanced)
// Runs ONCE over either Hd2dWorldScene OR Plate25dScene inside the same
// WebGL2 renderer:
//   - Main HDR RT with samples: 0 + DepthTexture (saves MSAA VRAM, enables DoF)
//   - Separable 2-mip (1/2 + 1/4) 5-tap Gaussian bloom strictly on emissives
//   - Optional subtle Octopath-style tilt-shift miniature DoF (<= 2.2 px cap)
//   - Post-ACES split-toning (cool shadows / warm highlights around uDayTint)
//   - Exact piecewise linearToSrgb transfer (eliminates deep shadow banding)
//   - Iron-slate shadow lift + protected warm amber & spectral cyan highlights
//   - Subtle midtone paper grain (NO log-depth Sobel, NO crosshatch double-inking)
//   - Veil-tier vignette + non-obscuring edge-only BD telegraph vignette
//   - Tone-coded BD impact frames (gold / crimson / cyan / ink) with radial
//     comic speed lines & subtle Ben-Day halftone burst accents
//   - 250ms ink-wash page-turn wipe
// ============================================================================

export type BdImpactTone = 'gold' | 'crimson' | 'cyan' | 'ink';
export type BdTelegraphTone = 'none' | 'gold' | 'crimson' | 'cyan';

export interface BdBattlePostOverlay {
  impactFlash?: number;
  impactTone?: BdImpactTone;
  telegraphTone?: BdTelegraphTone;
  telegraphProgress?: number;
  speedLines?: number;
}

export interface BdPostPassParams {
  veilPressure: number; // 0..100
  plateTransition: number; // 0..1 (peaks at 0.5)
  impactFlash: number; // 0..1
  bloomStrength: number; // 0..1
  exposure?: number;
  dayTint?: [number, number, number];
  dofStrength?: number; // 0..1 (default 0)
  timeSec: number;
  // Phase 1.3 optional BD combat post-FX overrides (also auto-read from activeScene.userData.bdPostBattle)
  impactTone?: BdImpactTone;
  telegraphTone?: BdTelegraphTone;
  telegraphProgress?: number; // 0..1
  speedLines?: number; // 0..1
}

const IMPACT_TONE_INDEX: Record<BdImpactTone, number> = {
  gold: 0,
  crimson: 1,
  cyan: 2,
  ink: 3,
};

const TELEGRAPH_TONE_INDEX: Record<BdTelegraphTone, number> = {
  none: 0,
  gold: 1,
  crimson: 2,
  cyan: 3,
};

const FULLSCREEN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Half-res bloom extract: 4-tap box downsample + raised threshold above sunlit stone
// Linear [0..4] packed into UnsignedByteType via sqrt(c * 0.25) to prevent halo banding
const BLOOM_EXTRACT_FRAGMENT = /* glsl */ `
  uniform sampler2D tColor;
  uniform vec2 uFullTexel;
  varying vec2 vUv;

  vec3 sampleExtract(vec2 uv) {
    vec3 c = max(texture2D(tColor, clamp(uv, vec2(0.001), vec2(0.999))).rgb, vec3(0.0));
    float peak = max(c.r, max(c.g, c.b));
    float warmBoost = smoothstep(0.16, 0.42, c.r - c.b) * 0.14;
    float cyanBoost = smoothstep(0.12, 0.36, max(c.g, c.b) - c.r) * 0.18;
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // Strictly above bright daytime cobblestones: only amber windows, flames, fanals & runes
    float w = smoothstep(0.95, 1.55, max(lum, peak * 0.90) + warmBoost + cyanBoost);
    return min(c * w, vec3(4.0));
  }

  void main() {
    vec2 h = uFullTexel * 0.5;
    vec3 lin = (
      sampleExtract(vUv + vec2(-h.x, -h.y)) +
      sampleExtract(vUv + vec2( h.x, -h.y)) +
      sampleExtract(vUv + vec2(-h.x,  h.y)) +
      sampleExtract(vUv + vec2( h.x,  h.y))
    ) * 0.25;
    gl_FragColor = vec4(sqrt(clamp(lin * 0.25, 0.0, 1.0)), 1.0);
  }
`;

// Separable 5-tap linear-sampled Gaussian (= effective 9-tap kernel)
const BLOOM_BLUR_FRAGMENT = /* glsl */ `
  uniform sampler2D tInput;
  uniform vec2 uStep;
  varying vec2 vUv;

  vec3 decodeNorm(vec3 e) {
    return e * e;
  }

  void main() {
    vec3 acc = decodeNorm(texture2D(tInput, clamp(vUv, vec2(0.001), vec2(0.999))).rgb) * 0.227027;
    vec2 o1 = uStep * 1.384615;
    vec2 o2 = uStep * 3.230769;
    acc += decodeNorm(texture2D(tInput, clamp(vUv + o1, vec2(0.001), vec2(0.999))).rgb) * 0.316216;
    acc += decodeNorm(texture2D(tInput, clamp(vUv - o1, vec2(0.001), vec2(0.999))).rgb) * 0.316216;
    acc += decodeNorm(texture2D(tInput, clamp(vUv + o2, vec2(0.001), vec2(0.999))).rgb) * 0.070270;
    acc += decodeNorm(texture2D(tInput, clamp(vUv - o2, vec2(0.001), vec2(0.999))).rgb) * 0.070270;
    gl_FragColor = vec4(sqrt(clamp(acc, 0.0, 1.0)), 1.0);
  }
`;

const BD_POST_FRAGMENT = /* glsl */ `
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform sampler2D tBloomHalf;
  uniform sampler2D tBloomQtr;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uExposure;
  uniform vec3 uDayTint;
  uniform float uBloomStrength;
  uniform float uDofStrength;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform float uVeil;
  uniform float uTransition;
  uniform float uImpactFlash;
  uniform float uImpactTone;        // 0=gold, 1=crimson, 2=cyan, 3=ink
  uniform float uTelegraphTone;     // 0=none, 1=gold, 2=crimson, 3=cyan
  uniform float uTelegraphProgress; // 0..1
  uniform float uSpeedLines;        // 0..1
  uniform vec3 uInkColor;
  uniform vec3 uGoldColor;
  uniform vec3 uCyanColor;
  uniform vec3 uCrimsonColor;

  varying vec2 vUv;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float paperNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float linearizeDepth(float depthSample) {
    float z = depthSample * 2.0 - 1.0;
    return (2.0 * uCameraNear * uCameraFar) /
      max(0.0001, uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear));
  }

  vec3 acesFilmic(vec3 x) {
    x *= max(0.25, uExposure);
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  // Exact piecewise sRGB transfer function (prevents banding in deep shadows)
  vec3 linearToSrgb(vec3 lin) {
    vec3 c = max(lin, vec3(0.0));
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow(max(c, vec3(0.00001)), vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(vec3(0.0031308), c));
  }

  vec3 decodeBloom(sampler2D tex, vec2 uv) {
    vec3 e = texture2D(tex, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
    return (e * e) * 4.0;
  }

  // Procedural Franco-Belgian comic radial speed-line field (open center -> sharp edge streaks)
  float computeSpeedLines(vec2 centered, float timeVal) {
    float rad = length(centered * vec2(1.18, 0.92));
    float outerBand = smoothstep(0.46, 0.98, rad);
    if (outerBand < 0.001) return 0.0;
    float ang = atan(centered.y, centered.x);
    float sector = floor((ang + 3.14159265) * 14.5 + floor(timeVal * 24.0) * 0.37);
    float rnd = hash12(vec2(sector, 11.7));
    float fracAng = fract((ang + 3.14159265) * 14.5);
    float width = mix(0.08, 0.24, rnd);
    float spike = 1.0 - smoothstep(0.0, width, abs(fracAng - 0.5));
    float startR = mix(0.48, 0.78, fract(rnd * 7.13));
    return spike * smoothstep(startR, startR + 0.26, rad) * outerBand;
  }

  // Subtle BD Ben-Day halftone dots strictly in peripheral burst zone
  float computeHalftoneBurst(vec2 px, float edgeMask) {
    if (edgeMask < 0.01) return 0.0;
    vec2 cell = fract(px / 7.5) - 0.5;
    float dotDist = length(cell);
    float radius = clamp(edgeMask * 0.44, 0.0, 0.44);
    return 1.0 - smoothstep(radius - 0.07, radius + 0.04, dotDist);
  }

  void main() {
    vec2 texel = 1.0 / max(uResolution, vec2(1.0));
    vec3 hdr = texture2D(tColor, vUv).rgb;

    // 1. Subtle Octopath-style miniature tilt-shift DoF (edges only, ink stays sharp)
    if (uDofStrength > 0.001) {
      float rawD = texture2D(tDepth, vUv).x;
      float linD = linearizeDepth(rawD);
      float centerD = linearizeDepth(texture2D(tDepth, vec2(0.5, 0.52)).x);
      float bandDist = abs(vUv.y - 0.52);
      float bandMask = smoothstep(0.18, 0.48, bandDist);
      float depthDiff = clamp(abs(linD - centerD) / max(centerD * 1.15, 12.0), 0.0, 1.0);
      float dofMix = clamp(bandMask * (0.45 + 0.55 * depthDiff) * uDofStrength, 0.0, 0.85);
      if (dofMix > 0.004) {
        float radius = min(2.2, 2.2 * dofMix);
        vec2 o = texel * radius;
        float d = 0.70710678;
        vec3 bokeh = texture2D(tColor, clamp(vUv + vec2( o.x,  0.0), vec2(0.001), vec2(0.999))).rgb
                   + texture2D(tColor, clamp(vUv + vec2(-o.x,  0.0), vec2(0.001), vec2(0.999))).rgb
                   + texture2D(tColor, clamp(vUv + vec2( 0.0,  o.y), vec2(0.001), vec2(0.999))).rgb
                   + texture2D(tColor, clamp(vUv + vec2( 0.0, -o.y), vec2(0.001), vec2(0.999))).rgb
                   + texture2D(tColor, clamp(vUv + vec2( o.x * d,  o.y * d), vec2(0.001), vec2(0.999))).rgb
                   + texture2D(tColor, clamp(vUv + vec2(-o.x * d,  o.y * d), vec2(0.001), vec2(0.999))).rgb
                   + texture2D(tColor, clamp(vUv + vec2( o.x * d, -o.y * d), vec2(0.001), vec2(0.999))).rgb
                   + texture2D(tColor, clamp(vUv + vec2(-o.x * d, -o.y * d), vec2(0.001), vec2(0.999))).rgb;
        hdr = mix(hdr, bokeh * 0.125, dofMix * 0.72);
      }
    }

    // 2. Separable 2-mip (1/2 + 1/4) selective bloom strictly on bright emissives
    if (uBloomStrength > 0.005) {
      vec3 bloom = decodeBloom(tBloomHalf, vUv) * 0.52
                 + decodeBloom(tBloomQtr, vUv) * 0.48;
      hdr += bloom * uBloomStrength;
    }

    // 3. ACES filmic tonemap followed by post-ACES split-toning anchored on uDayTint
    vec3 tonemapped = acesFilmic(hdr);
    float lumaLin = dot(tonemapped, vec3(0.2126, 0.7152, 0.0722));
    float shW = 1.0 - smoothstep(0.0, 0.48, lumaLin);
    float hiW = smoothstep(0.28, 0.85, lumaLin);
    float tintActive = smoothstep(0.0, 0.02, length(uDayTint - vec3(1.0)));
    vec3 shGrade = uDayTint * mix(vec3(1.0), vec3(0.94, 0.98, 1.06), tintActive);
    vec3 hiGrade = uDayTint * mix(vec3(1.0), vec3(1.04, 1.00, 0.95), tintActive);
    vec3 postTint = mix(uDayTint, shGrade, shW * 0.75);
    postTint = mix(postTint, hiGrade, hiW * 0.75);
    // Keep glowing lamps, amber windows & cyan runes vivid even under cool night tint
    float emisProtect = smoothstep(0.72, 0.98, max(tonemapped.r, max(tonemapped.g, tonemapped.b)));
    postTint = mix(postTint, mix(vec3(1.0), uDayTint, 0.35), emisProtect * 0.65);

    vec3 srgb = linearToSrgb(clamp(tonemapped * postTint, 0.0, 1.0));
    float lum = dot(srgb, vec3(0.299, 0.587, 0.114));

    // 4. Protect warm amber hearths/lanterns and spectral cyan Ys runes (no global desat)
    float warmMask = smoothstep(0.10, 0.28, srgb.r - srgb.b) * smoothstep(0.24, 0.72, srgb.r);
    float cyanMask = smoothstep(0.06, 0.22, max(srgb.g, srgb.b) - srgb.r) * smoothstep(0.15, 0.55, max(srgb.g, srgb.b));
    float protect = clamp(warmMask + cyanMask, 0.0, 1.0);

    float sat = mix(1.00 - uVeil * 0.06, 1.12, protect);
    srgb = clamp(mix(vec3(lum), srgb, sat), 0.0, 1.0);

    // 5. Iron-slate shadow lift (prevents crushed blacks, preserves BD gouache depth)
    float shadowMask = 1.0 - smoothstep(0.0, 0.42, lum);
    vec3 slateLift = mix(vec3(0.015, 0.022, 0.029), vec3(0.012, 0.032, 0.039), uVeil);
    srgb = clamp(srgb + slateLift * shadowMask, 0.0, 1.0);
    srgb += vec3(0.032, 0.014, -0.010) * warmMask * smoothstep(0.32, 0.86, lum);
    srgb = clamp(srgb, 0.0, 1.0);

    // 6. Subtle paper grain strictly in midtones
    vec2 px = gl_FragCoord.xy;
    float grain = (paperNoise(px * 0.28) * 0.65 + paperNoise(px * 0.62 + vec2(17.3, 9.1)) * 0.35 - 0.5);
    float midMask = smoothstep(0.06, 0.28, lum) * (1.0 - smoothstep(0.74, 0.96, lum));
    srgb = clamp(srgb + grain * 0.016 * midMask, 0.0, 1.0);

    // 7. Veil-tier vignette (tightens subtly from crachin -> grain -> glas)
    vec2 vigUv = vUv * 2.0 - 1.0;
    float vigStart = mix(0.56, 0.36, uVeil);
    float vigEnd = mix(1.38, 1.16, uVeil);
    float vigStrength = mix(0.22, 0.44, uVeil);
    float vigAmt = smoothstep(vigStart, vigEnd, length(vigUv * vec2(0.92, 1.04)));
    vec3 vigTint = mix(uInkColor, vec3(0.04, 0.11, 0.14), uVeil * 0.6);
    srgb = mix(srgb, vigTint, vigAmt * vigStrength);

    // 7b. Edge-only BD telegraph vignette (strictly outside central combat/QTE zone)
    if (uTelegraphTone > 0.5) {
      float edgeRad = length(vigUv * vec2(0.90, 1.05));
      float edgeBand = smoothstep(0.76, 1.24, edgeRad);
      float pulse = 0.58 + 0.42 * sin(uTime * mix(8.0, 20.0, uTelegraphProgress));
      float progGain = mix(0.42, 1.0, uTelegraphProgress);
      vec3 telCol = uGoldColor;
      if (uTelegraphTone > 1.5 && uTelegraphTone < 2.5) {
        telCol = uCrimsonColor;
      } else if (uTelegraphTone >= 2.5) {
        telCol = uCyanColor;
      }
      float telAlpha = edgeBand * pulse * progGain * 0.28;
      // Thin crisp ink-and-color border framing without ever washing over QTE UI
      srgb = mix(srgb, mix(uInkColor, telCol, 0.78), clamp(telAlpha, 0.0, 0.34));
    }

    // 7c. Dynamic radial BD comic speed lines on ultimates / counters / heavy lunges
    float linesStrength = clamp(uSpeedLines + uImpactFlash * 0.75, 0.0, 1.0);
    if (linesStrength > 0.02) {
      float speedMask = computeSpeedLines(vigUv, uTime);
      vec3 lineCol = mix(uInkColor, vec3(0.98, 0.96, 0.90), smoothstep(0.35, 0.75, lum));
      if (uImpactTone > 1.5 && uImpactTone < 2.5) {
        lineCol = mix(uInkColor, uCyanColor, 0.85);
      } else if (uImpactTone > 0.5 && uImpactTone < 1.5) {
        lineCol = mix(uInkColor, uCrimsonColor, 0.82);
      } else if (uImpactTone < 0.5) {
        lineCol = mix(uInkColor, uGoldColor, 0.78);
      }
      srgb = mix(srgb, lineCol, clamp(speedMask * linesStrength * 0.46, 0.0, 0.52));
    }

    // 8. Tone-coded high-contrast Franco-Belgian BD impact frame flash
    //    0=gold (parry/crit/reaction), 1=crimson (unblockable/hit),
    //    2=cyan (runic interrupt/Ys burst), 3=ink (classic noir/white graphic novel flash)
    if (uImpactFlash > 0.001) {
      float rim = smoothstep(0.46, 1.06, length(vigUv * vec2(0.95, 1.02)));
      float halftone = computeHalftoneBurst(px, rim * uImpactFlash);
      float poster = smoothstep(0.28, 0.56, lum);
      vec3 flashCol;
      float maxBlend = 0.82;

      if (uImpactTone < 0.5) {
        // Gold: ink & burnished gold posterization + spectral rim + halftone corners
        flashCol = mix(uInkColor * 0.82, uGoldColor, poster);
        flashCol = mix(flashCol, vec3(1.0, 0.96, 0.82), smoothstep(0.74, 0.94, lum) * 0.55);
        flashCol = mix(flashCol, uInkColor, halftone * 0.42);
      } else if (uImpactTone < 1.5) {
        // Crimson: dark ink core + jagged crimson comic warning rim (preserves center clarity)
        vec3 crimTint = mix(uInkColor * 0.78, uCrimsonColor, poster * 0.88);
        flashCol = mix(srgb * 0.75 + uCrimsonColor * 0.25, crimTint, 0.45 + rim * 0.55);
        flashCol = mix(flashCol, uInkColor, halftone * 0.52);
        maxBlend = 0.68;
      } else if (uImpactTone < 2.5) {
        // Cyan: deep Annwn ink & luminous cyan runic shatter posterization
        flashCol = mix(vec3(0.03, 0.08, 0.12), uCyanColor, poster);
        flashCol = mix(flashCol, vec3(0.90, 1.0, 0.99), smoothstep(0.72, 0.92, lum) * 0.65);
        flashCol = mix(flashCol, vec3(0.48, 0.36, 0.96), rim * 0.28);
        flashCol = mix(flashCol, uInkColor, halftone * 0.36);
      } else {
        // Ink: classic Franco-Belgian noir & parchment-white woodcut impact frame!
        float hiCut = smoothstep(0.32, 0.54, lum);
        flashCol = mix(uInkColor * 0.72, vec3(0.97, 0.95, 0.90), hiCut);
        flashCol = mix(flashCol, uInkColor, halftone * 0.48);
        maxBlend = 0.80;
      }

      srgb = mix(srgb, flashCol, clamp(uImpactFlash * maxBlend, 0.0, maxBlend));
    }

    // 9. 250ms ink-wash vignette page-turn wipe during scene swaps
    if (uTransition > 0.001) {
      float edgeNoise = (paperNoise(vUv * vec2(10.0, 6.0) + vec2(uTime * 0.2, 2.7)) - 0.5) * 0.22;
      float radial = length(vigUv * vec2(0.84, 1.0)) + edgeNoise;
      float sweep = mix(-0.1, 1.55, 1.0 - uTransition);
      float mask = smoothstep(sweep - 0.18, sweep + 0.08, radial);
      float wipeAlpha = max(mask, smoothstep(0.72, 1.0, uTransition));
      srgb = mix(srgb, uInkColor, clamp(wipeAlpha, 0.0, 1.0));
    }

    gl_FragColor = vec4(srgb, 1.0);
  }
`;

function createBloomRT(width: number, height: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(Math.max(2, width), Math.max(2, height), {
    type: THREE.UnsignedByteType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
    samples: 0,
  });
}

function createDepthTex(width: number, height: number): THREE.DepthTexture {
  const tex = new THREE.DepthTexture(Math.max(2, width), Math.max(2, height));
  tex.type = THREE.UnsignedIntType;
  tex.format = THREE.DepthFormat;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

export class BdPostPass {
  public readonly renderTarget: THREE.WebGLRenderTarget;
  private depthTexture: THREE.DepthTexture;

  private readonly rtBloomHalfA: THREE.WebGLRenderTarget;
  private readonly rtBloomHalfB: THREE.WebGLRenderTarget;
  private readonly rtBloomQtrA: THREE.WebGLRenderTarget;
  private readonly rtBloomQtrB: THREE.WebGLRenderTarget;

  private readonly postScene: THREE.Scene;
  private readonly postCamera: THREE.OrthographicCamera;
  private readonly quadGeom: THREE.PlaneGeometry;
  private readonly extractMat: THREE.ShaderMaterial;
  private readonly blurMat: THREE.ShaderMaterial;
  private readonly postMat: THREE.ShaderMaterial;
  private readonly quadMesh: THREE.Mesh;

  private width: number;
  private height: number;
  private halfW: number;
  private halfH: number;
  private qtrW: number;
  private qtrH: number;

  constructor(renderer: THREE.WebGLRenderer, width: number, height: number) {
    const isWebGL2 = renderer.capabilities.isWebGL2;
    const targetType = isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.width = Math.max(2, Math.floor(width));
    this.height = Math.max(2, Math.floor(height));
    this.halfW = Math.max(2, Math.floor(this.width / 2));
    this.halfH = Math.max(2, Math.floor(this.height / 2));
    this.qtrW = Math.max(2, Math.floor(this.width / 4));
    this.qtrH = Math.max(2, Math.floor(this.height / 4));

    this.depthTexture = createDepthTex(this.width, this.height);
    this.renderTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: targetType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: this.depthTexture,
      samples: 0,
    });

    this.rtBloomHalfA = createBloomRT(this.halfW, this.halfH);
    this.rtBloomHalfB = createBloomRT(this.halfW, this.halfH);
    this.rtBloomQtrA = createBloomRT(this.qtrW, this.qtrH);
    this.rtBloomQtrB = createBloomRT(this.qtrW, this.qtrH);

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeom = new THREE.PlaneGeometry(2, 2);

    this.extractMat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.renderTarget.texture },
        uFullTexel: { value: new THREE.Vector2(1 / this.width, 1 / this.height) },
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: BLOOM_EXTRACT_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tInput: { value: this.rtBloomHalfA.texture },
        uStep: { value: new THREE.Vector2(1 / this.halfW, 0) },
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: BLOOM_BLUR_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.renderTarget.texture },
        tDepth: { value: this.depthTexture },
        tBloomHalf: { value: this.rtBloomHalfA.texture },
        tBloomQtr: { value: this.rtBloomQtrB.texture },
        uResolution: { value: new THREE.Vector2(this.width, this.height) },
        uTime: { value: 0 },
        uExposure: { value: 1.08 },
        uDayTint: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
        uBloomStrength: { value: 0.34 },
        uDofStrength: { value: 0.0 },
        uCameraNear: { value: 0.5 },
        uCameraFar: { value: 260.0 },
        uVeil: { value: 0 },
        uTransition: { value: 0 },
        uImpactFlash: { value: 0 },
        uImpactTone: { value: 0 },
        uTelegraphTone: { value: 0 },
        uTelegraphProgress: { value: 0 },
        uSpeedLines: { value: 0 },
        uInkColor: { value: new THREE.Color('#0c1216') },
        uGoldColor: { value: new THREE.Color('#f4c462') },
        uCyanColor: { value: new THREE.Color('#4cf2df') },
        uCrimsonColor: { value: new THREE.Color('#e8404a') },
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: BD_POST_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.quadMesh = new THREE.Mesh(this.quadGeom, this.postMat);
    this.quadMesh.frustumCulled = false;
    this.postScene.add(this.quadMesh);
  }

  public setSize(width: number, height: number): void {
    const w = Math.max(2, Math.floor(width));
    const h = Math.max(2, Math.floor(height));
    if (w === this.width && h === this.height) return;

    this.width = w;
    this.height = h;
    this.halfW = Math.max(2, Math.floor(w / 2));
    this.halfH = Math.max(2, Math.floor(h / 2));
    this.qtrW = Math.max(2, Math.floor(w / 4));
    this.qtrH = Math.max(2, Math.floor(h / 4));

    // Recreate DepthTexture so Three.js r170 always allocates matching depth dimensions
    const oldDepth = this.depthTexture;
    this.depthTexture = createDepthTex(w, h);
    this.renderTarget.depthTexture = this.depthTexture;
    this.postMat.uniforms.tDepth.value = this.depthTexture;
    oldDepth.dispose();

    this.renderTarget.setSize(w, h);
    this.rtBloomHalfA.setSize(this.halfW, this.halfH);
    this.rtBloomHalfB.setSize(this.halfW, this.halfH);
    this.rtBloomQtrA.setSize(this.qtrW, this.qtrH);
    this.rtBloomQtrB.setSize(this.qtrW, this.qtrH);

    this.extractMat.uniforms.uFullTexel.value.set(1 / w, 1 / h);
    this.postMat.uniforms.uResolution.value.set(w, h);
  }

  public render(
    renderer: THREE.WebGLRenderer,
    activeScene: THREE.Scene,
    activeCamera: THREE.Camera,
    params: BdPostPassParams
  ): void {
    const bloomStrength = Math.max(0, params.bloomStrength);
    const dofStrength = Math.max(0, Math.min(1, params.dofStrength ?? 0));
    const battleOverlay = activeScene.userData?.bdPostBattle as BdBattlePostOverlay | undefined;

    const resolvedImpactFlash = Math.max(
      0,
      Math.min(1, Math.max(params.impactFlash, battleOverlay?.impactFlash ?? 0))
    );
    const resolvedImpactTone: BdImpactTone =
      params.impactTone ?? battleOverlay?.impactTone ?? 'gold';
    const resolvedTelegraphTone: BdTelegraphTone =
      params.telegraphTone ?? battleOverlay?.telegraphTone ?? 'none';
    const resolvedTelegraphProgress = Math.max(
      0,
      Math.min(1, params.telegraphProgress ?? battleOverlay?.telegraphProgress ?? 0)
    );
    const resolvedSpeedLines = Math.max(
      0,
      Math.min(1, params.speedLines ?? battleOverlay?.speedLines ?? 0)
    );

    this.postMat.uniforms.uTime.value = params.timeSec;
    this.postMat.uniforms.uVeil.value = Math.max(0, Math.min(1, params.veilPressure / 100));
    this.postMat.uniforms.uTransition.value = Math.max(0, Math.min(1, params.plateTransition));
    this.postMat.uniforms.uImpactFlash.value = resolvedImpactFlash;
    this.postMat.uniforms.uImpactTone.value = IMPACT_TONE_INDEX[resolvedImpactTone] ?? 0;
    this.postMat.uniforms.uTelegraphTone.value = TELEGRAPH_TONE_INDEX[resolvedTelegraphTone] ?? 0;
    this.postMat.uniforms.uTelegraphProgress.value = resolvedTelegraphProgress;
    this.postMat.uniforms.uSpeedLines.value = resolvedSpeedLines;
    this.postMat.uniforms.uBloomStrength.value = bloomStrength;
    this.postMat.uniforms.uDofStrength.value = dofStrength;

    if (activeCamera instanceof THREE.PerspectiveCamera) {
      this.postMat.uniforms.uCameraNear.value = activeCamera.near;
      this.postMat.uniforms.uCameraFar.value = activeCamera.far;
    }

    if (params.exposure !== undefined) {
      this.postMat.uniforms.uExposure.value = params.exposure;
    }
    const dayTintU = this.postMat.uniforms.uDayTint.value as THREE.Vector3;
    if (params.dayTint) {
      dayTintU.set(params.dayTint[0], params.dayTint[1], params.dayTint[2]);
    } else {
      dayTintU.set(1.0, 1.0, 1.0);
    }

    // 1. Render active scene into linear HDR main target (samples: 0 + DepthTexture)
    renderer.setRenderTarget(this.renderTarget);
    renderer.clear();
    renderer.render(activeScene, activeCamera);

    // 2. Separable 2-mip Gaussian bloom (skipped entirely on low quality)
    if (bloomStrength > 0.005) {
      this.quadMesh.material = this.extractMat;
      this.extractMat.uniforms.tColor.value = this.renderTarget.texture;
      renderer.setRenderTarget(this.rtBloomHalfA);
      renderer.render(this.postScene, this.postCamera);

      this.quadMesh.material = this.blurMat;
      const stepU = this.blurMat.uniforms.uStep.value as THREE.Vector2;

      // Half-res separable blur (H -> B, V -> A)
      this.blurMat.uniforms.tInput.value = this.rtBloomHalfA.texture;
      stepU.set(1 / this.halfW, 0);
      renderer.setRenderTarget(this.rtBloomHalfB);
      renderer.render(this.postScene, this.postCamera);

      this.blurMat.uniforms.tInput.value = this.rtBloomHalfB.texture;
      stepU.set(0, 1 / this.halfH);
      renderer.setRenderTarget(this.rtBloomHalfA);
      renderer.render(this.postScene, this.postCamera);

      // Quarter-res downsample + isotropic blur (H from halfA -> qtrA, V -> qtrB, H -> qtrA, V -> qtrB)
      this.blurMat.uniforms.tInput.value = this.rtBloomHalfA.texture;
      stepU.set(1 / this.halfW, 0);
      renderer.setRenderTarget(this.rtBloomQtrA);
      renderer.render(this.postScene, this.postCamera);

      this.blurMat.uniforms.tInput.value = this.rtBloomQtrA.texture;
      stepU.set(0, 1 / this.qtrH);
      renderer.setRenderTarget(this.rtBloomQtrB);
      renderer.render(this.postScene, this.postCamera);

      this.blurMat.uniforms.tInput.value = this.rtBloomQtrB.texture;
      stepU.set(1 / this.qtrW, 0);
      renderer.setRenderTarget(this.rtBloomQtrA);
      renderer.render(this.postScene, this.postCamera);

      this.blurMat.uniforms.tInput.value = this.rtBloomQtrA.texture;
      stepU.set(0, 1 / this.qtrH);
      renderer.setRenderTarget(this.rtBloomQtrB);
      renderer.render(this.postScene, this.postCamera);
    }

    // 3. Final composite to canvas
    this.quadMesh.material = this.postMat;
    renderer.setRenderTarget(null);
    renderer.render(this.postScene, this.postCamera);
  }

  public dispose(): void {
    this.depthTexture.dispose();
    this.renderTarget.dispose();
    this.rtBloomHalfA.dispose();
    this.rtBloomHalfB.dispose();
    this.rtBloomQtrA.dispose();
    this.rtBloomQtrB.dispose();
    this.quadGeom.dispose();
    this.extractMat.dispose();
    this.blurMat.dispose();
    this.postMat.dispose();
  }
}
