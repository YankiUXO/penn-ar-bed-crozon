import * as THREE from 'three';

// ============================================================================
// PENN-AR-BED V2 — UNIFIED BD POST-PROCESSING PASS
// Runs ONCE over either Hd2dWorldScene OR Plate25dScene inside the same
// WebGL2 renderer:
//   - Selective bloom on bright emissives / fx_mask amber & cyan peaks
//   - Iron-slate shadow lift + protected warm amber & spectral cyan highlights
//   - Subtle midtone paper grain (NO log-depth Sobel, NO crosshatch double-inking)
//   - Veil-tier vignette & tint (crachin -> grain -> glas)
//   - 250ms ink-wash page-turn transition wipe between HD-2D & 2.5D plates
//   - High-contrast ink-and-gold impact frame flash for 2.5D combat parries/breaks
// ============================================================================

export interface BdPostPassParams {
  veilPressure: number; // 0..100
  plateTransition: number; // 0..1 (peaks at 0.5)
  impactFlash: number; // 0..1
  bloomStrength: number; // 0..1
  exposure?: number;
  dayTint?: [number, number, number];
  timeSec: number;
}

const FULLSCREEN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BD_POST_FRAGMENT = /* glsl */ `
  uniform sampler2D tColor;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uExposure;
  uniform vec3 uDayTint;
  uniform float uBloomStrength;
  uniform float uVeil;
  uniform float uTransition;
  uniform float uImpactFlash;
  uniform vec3 uInkColor;
  uniform vec3 uGoldColor;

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

  vec3 acesFilmic(vec3 x) {
    x *= max(0.25, uExposure);
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  vec3 linearToSrgb(vec3 lin) {
    vec3 c = max(lin, vec3(0.0));
    return pow(c, vec3(1.0 / 2.2));
  }

  vec3 extractSelectiveBloom(vec2 uv) {
    vec3 c = texture2D(tColor, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
    float peak = max(c.r, max(c.g, c.b));
    float warmBoost = smoothstep(0.10, 0.34, c.r - c.b) * 0.14;
    float cyanBoost = smoothstep(0.08, 0.30, max(c.g, c.b) - c.r) * 0.16;
    float lum = dot(c, vec3(0.299, 0.587, 0.114));
    float w = smoothstep(0.76, 1.38, max(lum, peak * 0.92) + warmBoost + cyanBoost);
    return c * w;
  }

  void main() {
    vec2 texel = 1.0 / max(uResolution, vec2(1.0));
    vec3 hdr = texture2D(tColor, vUv).rgb;

    // 1. Selective multi-ring bloom strictly on bright emissive / fx_mask peaks
    if (uBloomStrength > 0.01) {
      vec3 bloom = extractSelectiveBloom(vUv) * 0.18;
      vec2 r0 = texel * 2.5;
      vec2 r1 = texel * 5.8;
      vec2 r2 = texel * 10.5;
      float diag = 0.7071;

      bloom += extractSelectiveBloom(vUv + vec2( r0.x, 0.0)) * 0.08;
      bloom += extractSelectiveBloom(vUv + vec2(-r0.x, 0.0)) * 0.08;
      bloom += extractSelectiveBloom(vUv + vec2(0.0,  r0.y)) * 0.08;
      bloom += extractSelectiveBloom(vUv + vec2(0.0, -r0.y)) * 0.08;
      bloom += extractSelectiveBloom(vUv + vec2( r1.x * diag,  r1.y * diag)) * 0.065;
      bloom += extractSelectiveBloom(vUv + vec2(-r1.x * diag,  r1.y * diag)) * 0.065;
      bloom += extractSelectiveBloom(vUv + vec2( r1.x * diag, -r1.y * diag)) * 0.065;
      bloom += extractSelectiveBloom(vUv + vec2(-r1.x * diag, -r1.y * diag)) * 0.065;
      bloom += extractSelectiveBloom(vUv + vec2( r2.x, 0.0)) * 0.045;
      bloom += extractSelectiveBloom(vUv + vec2(-r2.x, 0.0)) * 0.045;
      bloom += extractSelectiveBloom(vUv + vec2(0.0,  r2.y)) * 0.045;
      bloom += extractSelectiveBloom(vUv + vec2(0.0, -r2.y)) * 0.045;

      hdr += bloom * uBloomStrength;
    }

    vec3 srgb = linearToSrgb(acesFilmic(hdr * uDayTint));
    float lum = dot(srgb, vec3(0.299, 0.587, 0.114));

    // 2. Protect warm amber hearths/lanterns and spectral cyan Ys runes
    float warmMask = smoothstep(0.10, 0.28, srgb.r - srgb.b) * smoothstep(0.24, 0.72, srgb.r);
    float cyanMask = smoothstep(0.06, 0.22, max(srgb.g, srgb.b) - srgb.r) * smoothstep(0.15, 0.55, max(srgb.g, srgb.b));
    float protect = clamp(warmMask + cyanMask, 0.0, 1.0);

    float sat = mix(0.88 - uVeil * 0.10, 1.08, protect);
    srgb = clamp(mix(vec3(lum), srgb, sat), 0.0, 1.0);

    // 3. Iron-slate shadow lift (prevents crushed blacks, preserves BD gouache depth)
    float shadowMask = 1.0 - smoothstep(0.0, 0.42, lum);
    vec3 slateLift = mix(vec3(0.015, 0.022, 0.029), vec3(0.012, 0.032, 0.039), uVeil);
    srgb = clamp(srgb + slateLift * shadowMask, 0.0, 1.0);
    srgb += vec3(0.032, 0.014, -0.010) * warmMask * smoothstep(0.32, 0.86, lum);
    srgb = clamp(srgb, 0.0, 1.0);

    // 4. Subtle paper grain strictly in midtones
    vec2 px = gl_FragCoord.xy;
    float grain = (paperNoise(px * 0.28) * 0.65 + paperNoise(px * 0.62 + vec2(17.3, 9.1)) * 0.35 - 0.5);
    float midMask = smoothstep(0.06, 0.28, lum) * (1.0 - smoothstep(0.74, 0.96, lum));
    srgb = clamp(srgb + grain * 0.016 * midMask, 0.0, 1.0);

    // 5. Veil-tier vignette (tightens subtly from crachin -> grain -> glas)
    vec2 vigUv = vUv * 2.0 - 1.0;
    float vigStart = mix(0.56, 0.36, uVeil);
    float vigEnd = mix(1.38, 1.16, uVeil);
    float vigStrength = mix(0.22, 0.44, uVeil);
    float vigAmt = smoothstep(vigStart, vigEnd, length(vigUv * vec2(0.92, 1.04)));
    vec3 vigTint = mix(uInkColor, vec3(0.04, 0.11, 0.14), uVeil * 0.6);
    srgb = mix(srgb, vigTint, vigAmt * vigStrength);

    // 6. High-contrast ink-and-gold impact frame flash (2.5D combat parries/breaks)
    if (uImpactFlash > 0.001) {
      float poster = smoothstep(0.28, 0.56, lum);
      vec3 flashCol = mix(uInkColor * 0.85, uGoldColor, poster);
      // Slight cyan edge rim during impact frame
      float rim = smoothstep(0.52, 0.98, length(vigUv));
      flashCol = mix(flashCol, vec3(0.32, 0.95, 0.90), rim * 0.32);
      srgb = mix(srgb, flashCol, clamp(uImpactFlash * 0.82, 0.0, 0.82));
    }

    // 7. 250ms ink-wash vignette page-turn wipe during scene swaps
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

export class BdPostPass {
  public readonly renderTarget: THREE.WebGLRenderTarget;
  private readonly postScene: THREE.Scene;
  private readonly postCamera: THREE.OrthographicCamera;
  private readonly quadGeom: THREE.PlaneGeometry;
  private readonly postMat: THREE.ShaderMaterial;
  private readonly quadMesh: THREE.Mesh;

  constructor(renderer: THREE.WebGLRenderer, width: number, height: number) {
    const isWebGL2 = renderer.capabilities.isWebGL2;
    const targetType = isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.renderTarget = new THREE.WebGLRenderTarget(
      Math.max(2, width),
      Math.max(2, height),
      {
        type: targetType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
        samples: isWebGL2 ? 2 : 0,
      }
    );

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeom = new THREE.PlaneGeometry(2, 2);

    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.renderTarget.texture },
        uResolution: { value: new THREE.Vector2(Math.max(2, width), Math.max(2, height)) },
        uTime: { value: 0 },
        uExposure: { value: 1.08 },
        uDayTint: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
        uBloomStrength: { value: 0.34 },
        uVeil: { value: 0 },
        uTransition: { value: 0 },
        uImpactFlash: { value: 0 },
        uInkColor: { value: new THREE.Color('#0c1216') },
        uGoldColor: { value: new THREE.Color('#f4c462') },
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
    this.renderTarget.setSize(w, h);
    this.postMat.uniforms.uResolution.value.set(w, h);
  }

  public render(
    renderer: THREE.WebGLRenderer,
    activeScene: THREE.Scene,
    activeCamera: THREE.Camera,
    params: BdPostPassParams
  ): void {
    this.postMat.uniforms.uTime.value = params.timeSec;
    this.postMat.uniforms.uVeil.value = Math.max(0, Math.min(1, params.veilPressure / 100));
    this.postMat.uniforms.uTransition.value = Math.max(0, Math.min(1, params.plateTransition));
    this.postMat.uniforms.uImpactFlash.value = Math.max(0, Math.min(1, params.impactFlash));
    this.postMat.uniforms.uBloomStrength.value = params.bloomStrength;
    if (params.exposure !== undefined) {
      this.postMat.uniforms.uExposure.value = params.exposure;
    }
    const dayTintU = this.postMat.uniforms.uDayTint.value as THREE.Vector3;
    if (params.dayTint) {
      dayTintU.set(params.dayTint[0], params.dayTint[1], params.dayTint[2]);
    } else {
      dayTintU.set(1.0, 1.0, 1.0);
    }

    renderer.setRenderTarget(this.renderTarget);
    renderer.clear();
    renderer.render(activeScene, activeCamera);

    renderer.setRenderTarget(null);
    renderer.render(this.postScene, this.postCamera);
  }

  public dispose(): void {
    this.renderTarget.dispose();
    this.quadGeom.dispose();
    this.postMat.dispose();
  }
}
