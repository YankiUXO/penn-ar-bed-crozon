import * as THREE from 'three';

// ============================================================================
// PENN-AR-BED PHASE 1.3 — 2.5D MULTI-FRAME & PROCEDURAL COMBAT ACTOR RIG
// Replaces rigid 6-pose snapping with smooth multi-frame sequences,
// volume-preserving breathing, shear/lunge curves, pooled dodge afterimage
// ghosts, dynamic contact shadow, hero Posture Aura ground ring, and shader
// ink-dissolve on defeat. Zero per-frame allocations & full .dispose() hygiene.
// ============================================================================

export type CombatRigAnimId =
  | 'idle_breath'
  | 'dash_in'
  | 'windup'
  | 'strike_1'
  | 'strike_2'
  | 'cast_channel'
  | 'cast_release'
  | 'parry_block'
  | 'dodge_ghost'
  | 'hurt_recoil'
  | 'stagger_loop'
  | 'defeat_dissolve'
  | 'posture_shift';

export interface CharacterSequenceDef {
  frames: string[];
  fps: number;
  loop?: boolean;
}

export interface CharacterManifestJson {
  id: string;
  uvOrigin: 'top-left';
  facing: 'left' | 'right';
  tokenSizeM: [number, number];
  combatSizeM: [number, number];
  grid?: [number, number];
  cellPx?: [number, number];
  pivot?: [number, number];
  poses: Record<string, { uv: [number, number, number, number] }>;
  sequences?: Partial<Record<CombatRigAnimId, CharacterSequenceDef>>;
}

export interface CombatActorRigConfig {
  id: string;
  texture: THREE.Texture;
  manifest: CharacterManifestJson;
  shadowTexture: THREE.Texture;
  postureAuraTexture?: THREE.Texture;
  baseX: number;
  baseY: number;
  baseZ: number;
  renderOrder: number;
  isHero: boolean;
  rimColor: THREE.Color;
  rimLightWorldX: number;
}

export interface CombatRigStepInput {
  animId: CombatRigAnimId;
  cinFwd: number;
  cinJumpY: number;
  hitFlash: number; // 0..1+
  isDead: boolean;
  isBroken?: boolean;
  postureAuraColor?: string;
  postureId?: string;
  deckOffsetX?: number;
  deckOffsetY?: number;
  deckRollRad?: number;
  dt: number;
  elapsedSec: number;
}

export interface CombatRigWorldAnchor {
  x: number;
  y: number;
  centerY: number;
  z: number;
  width: number;
  height: number;
}

const RIG_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPhase;
  uniform float uCapeSway;
  uniform float uShearX;
  varying vec2 vUv;
  varying float vLocalY;

  void main() {
    vec3 pos = position;
    // Boots anchored at local y = 0; cloak/shoulders sway & lean organically upward
    float upper = clamp(position.y, 0.0, 1.0);
    float sway = (sin(uTime * 1.95 + uPhase) * 0.65 + sin(uTime * 3.7 + uPhase * 1.4) * 0.35);
    pos.x += sway * 0.025 * (upper * upper) * uCapeSway;
    pos.x += uShearX * (upper * (0.35 + 0.65 * upper));
    vUv = uv;
    vLocalY = upper;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const RIG_FRAGMENT = /* glsl */ `
  uniform sampler2D tMap;
  uniform vec3 uColor;
  uniform vec3 uRimColor;
  uniform float uRimStrength;
  uniform vec2 uRimOffset;
  uniform vec4 uUvBounds; // uMin, vMin, uMax, vMax
  uniform float uOpacity;
  uniform float uHitFlash;
  uniform vec3 uHitFlashColor;
  uniform float uDissolve; // 0 = solid, 1 = fully dissolved into ink wisps
  uniform float uTime;
  varying vec2 vUv;
  varying float vLocalY;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float sampleCellAlpha(vec2 uv) {
    if (uv.x < uUvBounds.x || uv.x > uUvBounds.z || uv.y < uUvBounds.y || uv.y > uUvBounds.w) {
      return 0.0;
    }
    return texture2D(tMap, uv).a;
  }

  void main() {
    vec4 tex = texture2D(tMap, vUv);
    if (tex.a < 0.35) discard;

    // Ink-wash defeat dissolve (dissolves top-down & noisily into dark ink + cyan ember edge)
    float dissolveEdge = 0.0;
    if (uDissolve > 0.005) {
      vec2 cellUv = (vUv - uUvBounds.xy) / max(vec2(0.0001), uUvBounds.zw - uUvBounds.xy);
      float n = vnoise(cellUv * vec2(11.0, 16.0) + vec2(0.0, uTime * 1.4)) * 0.65
              + vnoise(cellUv * vec2(26.0, 32.0)) * 0.35;
      float threshold = uDissolve * 1.18 - (1.0 - vLocalY) * 0.16;
      if (n < threshold) discard;
      dissolveEdge = 1.0 - smoothstep(threshold, threshold + 0.13, n);
    }

    vec3 col = tex.rgb * uColor;

    // Preserve deep Franco-Belgian #0d1114 ink lines during bright hit-flashes
    float lum = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    float inkProtect = smoothstep(0.05, 0.18, lum);

    if (uRimStrength > 0.01) {
      float aSide = sampleCellAlpha(vUv + vec2(uRimOffset.x, 0.0));
      float aDiag = sampleCellAlpha(vUv + vec2(uRimOffset.x * 0.75, uRimOffset.y));
      float aTop = sampleCellAlpha(vUv + vec2(0.0, uRimOffset.y * 0.8));
      float edge = clamp(1.0 - min(min(aSide, aDiag), mix(1.0, aTop, 0.55)), 0.0, 1.0);
      float bodyMask = smoothstep(0.08, 0.88, vLocalY);
      col += uRimColor * edge * bodyMask * uRimStrength;
    }

    if (uHitFlash > 0.01) {
      col = mix(col, uHitFlashColor, clamp(uHitFlash * 0.78, 0.0, 0.82) * (0.28 + 0.72 * inkProtect));
    }

    if (dissolveEdge > 0.01) {
      col = mix(col, vec3(0.32, 0.94, 0.88), dissolveEdge * 0.85);
    }

    float finalAlpha = clamp(tex.a * uOpacity, 0.0, 1.0);
    if (finalAlpha < 0.03) discard;
    gl_FragColor = vec4(col, finalAlpha);
  }
`;

const GHOST_FRAGMENT = /* glsl */ `
  uniform sampler2D tMap;
  uniform vec3 uGhostColor;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(tMap, vUv);
    if (tex.a < 0.35 || uOpacity < 0.01) discard;
    float lum = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    vec3 col = mix(vec3(0.05, 0.08, 0.11), uGhostColor, smoothstep(0.06, 0.55, lum));
    gl_FragColor = vec4(col, tex.a * uOpacity);
  }
`;

// Fallback sequence mapping so legacy 6-pose manifests work seamlessly alongside 12-frame sheets
const DEFAULT_HERO_SEQUENCES: Record<CombatRigAnimId, CharacterSequenceDef> = {
  idle_breath: { frames: ['idle', 'idle_b'], fps: 2.4, loop: true },
  dash_in: { frames: ['dash_in', 'windup'], fps: 9, loop: false },
  windup: { frames: ['windup'], fps: 6, loop: false },
  strike_1: { frames: ['windup', 'strike', 'strike_2'], fps: 12, loop: false },
  strike_2: { frames: ['strike', 'strike_2'], fps: 13, loop: false },
  cast_channel: { frames: ['cast_channel', 'windup'], fps: 4.5, loop: true },
  cast_release: { frames: ['cast_release', 'strike'], fps: 10, loop: false },
  parry_block: { frames: ['parry'], fps: 8, loop: false },
  dodge_ghost: { frames: ['dodge'], fps: 8, loop: false },
  hurt_recoil: { frames: ['hurt'], fps: 8, loop: false },
  stagger_loop: { frames: ['hurt', 'idle_b'], fps: 3.5, loop: true },
  defeat_dissolve: { frames: ['hurt'], fps: 4, loop: false },
  posture_shift: { frames: ['posture_shift', 'parry', 'idle'], fps: 6, loop: false },
};

const DEFAULT_ENEMY_SEQUENCES: Record<CombatRigAnimId, CharacterSequenceDef> = {
  idle_breath: { frames: ['idle', 'idle_b'], fps: 2.2, loop: true },
  dash_in: { frames: ['dash_in', 'windup'], fps: 9, loop: false },
  windup: { frames: ['windup', 'roar'], fps: 5, loop: false },
  strike_1: { frames: ['windup', 'strike', 'strike_2'], fps: 12, loop: false },
  strike_2: { frames: ['strike', 'strike_2'], fps: 13, loop: false },
  cast_channel: { frames: ['cast_channel', 'roar'], fps: 4.5, loop: true },
  cast_release: { frames: ['cast_release', 'strike'], fps: 10, loop: false },
  parry_block: { frames: ['windup'], fps: 6, loop: false },
  dodge_ghost: { frames: ['idle_b'], fps: 6, loop: false },
  hurt_recoil: { frames: ['hurt'], fps: 8, loop: false },
  stagger_loop: { frames: ['stagger', 'hurt'], fps: 3.5, loop: true },
  defeat_dissolve: { frames: ['death'], fps: 4, loop: false },
  posture_shift: { frames: ['roar', 'windup'], fps: 5, loop: false },
};

function easeOutCubic(t: number): number {
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u * u;
}

function easeOutQuart(t: number): number {
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u * u * u;
}

/**
 * Generates a shared procedural Celtic/Ogham ground Posture Aura ring texture.
 */
export function createPostureAuraTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;

    const grad = ctx.createRadialGradient(cx, cy, 42, cx, cy, 122);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.14)');
    grad.addColorStop(0.76, 'rgba(255, 255, 255, 0.36)');
    grad.addColorStop(0.88, 'rgba(255, 255, 255, 0.08)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Outer double inked + luminous ring
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(13, 17, 20, 0.82)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cx, cy, 98, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 98, 0, Math.PI * 2);
    ctx.stroke();

    // Inner dashed Celtic arcs
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2 + 0.08;
      const a1 = a0 + (Math.PI * 2) / 13;
      ctx.strokeStyle = 'rgba(13, 17, 20, 0.72)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx, cy, 76, a0, a1);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, 76, a0, a1);
      ctx.stroke();
    }

    // 12 ogham radial rune ticks
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r0 = i % 3 === 0 ? 79 : 84;
      const r1 = i % 3 === 0 ? 111 : 104;
      ctx.strokeStyle = 'rgba(13, 17, 20, 0.78)';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Resolves a semantic `CombatRigAnimId` from battle pose & live cinematic state.
 */
export function resolveHeroRigAnimId(
  heroPose: string,
  cinKind: string,
  cinSubPhase: string,
  cinPhaseProgress: number,
  isDead = false
): CombatRigAnimId {
  if (isDead) return 'defeat_dissolve';
  if (heroPose === 'hurt') return 'hurt_recoil';
  if (heroPose === 'parry') return 'parry_block';
  if (heroPose === 'dodge') return 'dodge_ghost';
  if (cinKind === 'posture_shift') return 'posture_shift';

  if (heroPose === 'counter' || cinKind === 'parry_counter' || cinKind === 'interrupt_counter') {
    if (cinSubPhase === 'windup') return 'windup';
    if (cinSubPhase === 'approach') return 'dash_in';
    if (cinSubPhase === 'impact_slowmo') return cinPhaseProgress > 0.45 ? 'strike_2' : 'strike_1';
    if (cinSubPhase === 'follow_through') return 'strike_2';
    return 'idle_breath';
  }

  if (heroPose === 'cast') {
    if (cinSubPhase === 'impact_slowmo' || cinSubPhase === 'follow_through') {
      return 'cast_release';
    }
    return 'cast_channel';
  }

  if (heroPose === 'lunge' || heroPose === 'strike') {
    if (cinSubPhase === 'windup') return 'windup';
    if (cinSubPhase === 'approach') return 'dash_in';
    if (cinSubPhase === 'impact_slowmo') return cinPhaseProgress > 0.5 ? 'strike_2' : 'strike_1';
    if (cinSubPhase === 'follow_through') return 'strike_2';
    if (cinSubPhase === 'return') return 'idle_breath';
    return 'strike_1';
  }

  if (heroPose === 'windup') return 'windup';
  if (heroPose === 'stagger') return 'stagger_loop';
  return 'idle_breath';
}

export function resolveEnemyRigAnimId(
  enemyPose: string,
  isDead: boolean,
  isBroken: boolean,
  isChargingSpell: boolean,
  isActiveEnemy: boolean,
  cinKind: string,
  cinSubPhase: string
): CombatRigAnimId {
  if (isDead || enemyPose === 'death' || enemyPose === 'dead') return 'defeat_dissolve';
  if (enemyPose === 'hurt') return 'hurt_recoil';
  if (enemyPose === 'stagger' || isBroken) return 'stagger_loop';
  if (enemyPose === 'roar') return 'posture_shift';
  if (isChargingSpell && enemyPose === 'windup') return 'cast_channel';
  if (isActiveEnemy && cinKind === 'enemy_lunge') {
    if (cinSubPhase === 'windup') return 'windup';
    if (cinSubPhase === 'approach') return 'dash_in';
    if (cinSubPhase === 'follow_through') return 'strike_2';
  }
  if (enemyPose === 'strike') return 'strike_1';
  if (enemyPose === 'windup') return 'windup';
  return 'idle_breath';
}

interface GhostTrailSlot {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  geom: THREE.PlaneGeometry;
  age: number;
  maxAge: number;
  active: boolean;
}

const GHOST_POOL_COUNT = 3;

export class CombatActorRig {
  public readonly id: string;
  public readonly isHero: boolean;
  public readonly root: THREE.Group;

  private readonly manifest: CharacterManifestJson;
  private readonly mesh: THREE.Mesh;
  private readonly geom: THREE.PlaneGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly shadow: THREE.Mesh;
  private readonly shadowGeom: THREE.PlaneGeometry;
  private readonly shadowMat: THREE.MeshBasicMaterial;

  // Optional Hero ground Posture Aura ring
  private readonly postureRing: THREE.Mesh | null = null;
  private readonly postureRingGeom: THREE.PlaneGeometry | null = null;
  private readonly postureRingMat: THREE.MeshBasicMaterial | null = null;
  private postureFlashTimer = 0;
  private lastPostureId = '';
  private lastPostureColor = '#c8a668';

  // Pooled dodge / high-speed dash afterimage ghost planes
  private readonly ghosts: GhostTrailSlot[] = [];
  private ghostSpawnAccum = 0;

  private readonly baseX: number;
  private readonly baseY: number;
  private readonly baseZ: number;
  private readonly baseW: number;
  private readonly baseH: number;
  private readonly baseScaleSign: number;
  private readonly phase: number;
  private readonly baseRimColor: THREE.Color;
  private readonly rimDir: number;

  private currentAnim: CombatRigAnimId = 'idle_breath';
  private animTimer = 0;
  private currentFramePose = '';
  private animOffsetX = 0;
  private animOffsetY = 0;
  private scaleXMult = 1;
  private scaleYMult = 1;
  private tiltZ = 0;
  private shearX = 0;
  private localHitStopTimer = 0;
  private hitStopTriggered = false;
  private prevHitFlash = 0;
  private defeatTimer = 0;
  private worldX = 0;
  private worldY = 0;

  constructor(cfg: CombatActorRigConfig) {
    this.id = cfg.id;
    this.isHero = cfg.isHero;
    this.manifest = cfg.manifest;
    this.baseX = cfg.baseX;
    this.baseY = cfg.baseY;
    this.baseZ = cfg.baseZ;
    this.baseW = cfg.manifest.combatSizeM[0];
    this.baseH = cfg.manifest.combatSizeM[1];
    this.baseScaleSign = cfg.isHero
      ? cfg.manifest.facing === 'right' ? 1 : -1
      : cfg.manifest.facing === 'left' ? 1 : -1;
    this.phase = cfg.isHero ? 0.0 : cfg.baseX * 0.73 + cfg.baseY * 0.41;
    this.baseRimColor = cfg.rimColor.clone();
    this.rimDir = (cfg.rimLightWorldX >= cfg.baseX ? 1 : -1) * this.baseScaleSign;
    this.worldX = cfg.baseX;
    this.worldY = cfg.baseY;

    this.root = new THREE.Group();

    // Main actor plane anchored bottom-center at local y = 0
    this.geom = new THREE.PlaneGeometry(1, 1);
    this.geom.translate(0, 0.5, 0);

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tMap: { value: cfg.texture },
        uColor: { value: new THREE.Color('#ffffff') },
        uRimColor: { value: cfg.rimColor.clone() },
        uRimStrength: { value: 0.44 },
        uRimOffset: { value: new THREE.Vector2(this.rimDir * 0.008, -0.008) },
        uUvBounds: { value: new THREE.Vector4(0, 0, 1, 1) },
        uTime: { value: 0 },
        uPhase: { value: this.phase },
        uCapeSway: { value: 1.0 },
        uShearX: { value: 0.0 },
        uOpacity: { value: 1.0 },
        uHitFlash: { value: 0.0 },
        uHitFlashColor: { value: new THREE.Color('#fff2dc') },
        uDissolve: { value: 0.0 },
      },
      vertexShader: RIG_VERTEX,
      fragmentShader: RIG_FRAGMENT,
      depthWrite: true,
      transparent: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    this.mesh = new THREE.Mesh(this.geom, this.mat);
    this.mesh.scale.set(this.baseW * this.baseScaleSign, this.baseH, 1);
    this.mesh.position.set(this.baseX, this.baseY, this.baseZ);
    this.mesh.renderOrder = cfg.renderOrder;
    this.root.add(this.mesh);

    // Ground contact shadow mesh (scales & fades with jumpY)
    this.shadowGeom = new THREE.PlaneGeometry(this.baseW * 0.92, this.baseW * 0.34);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: cfg.shadowTexture,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.shadow = new THREE.Mesh(this.shadowGeom, this.shadowMat);
    this.shadow.position.set(this.baseX, this.baseY + 0.06, 0.24);
    this.shadow.renderOrder = 3;
    this.root.add(this.shadow);

    // Hero projected Posture Aura ring on the ground
    if (cfg.isHero && cfg.postureAuraTexture) {
      this.postureRingGeom = new THREE.PlaneGeometry(this.baseW * 1.38, this.baseW * 0.56);
      this.postureRingMat = new THREE.MeshBasicMaterial({
        map: cfg.postureAuraTexture,
        color: new THREE.Color('#c8a668'),
        transparent: true,
        opacity: 0.54,
        depthWrite: false,
        blending: THREE.NormalBlending,
        side: THREE.DoubleSide,
      });
      this.postureRing = new THREE.Mesh(this.postureRingGeom, this.postureRingMat);
      this.postureRing.position.set(this.baseX, this.baseY + 0.09, 0.28);
      this.postureRing.renderOrder = 3.5;
      this.root.add(this.postureRing);
    }

    // Pre-allocate 3 pooled afterimage ghost planes (for dodge_ghost & dash_in)
    for (let i = 0; i < GHOST_POOL_COUNT; i++) {
      const gGeom = new THREE.PlaneGeometry(1, 1);
      gGeom.translate(0, 0.5, 0);
      const gMat = new THREE.ShaderMaterial({
        uniforms: {
          tMap: { value: cfg.texture },
          uGhostColor: { value: new THREE.Color('#5ef4ed') },
          uOpacity: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: GHOST_FRAGMENT,
        depthWrite: false,
        transparent: true,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const gMesh = new THREE.Mesh(gGeom, gMat);
      gMesh.visible = false;
      gMesh.renderOrder = cfg.renderOrder - 0.35 - i * 0.05;
      this.root.add(gMesh);
      this.ghosts.push({
        mesh: gMesh,
        mat: gMat,
        geom: gGeom,
        age: 1,
        maxAge: 0.26,
        active: false,
      });
    }

    this.applyPoseUv('idle');
  }

  public getWorldAnchor(): CombatRigWorldAnchor {
    return {
      x: this.worldX,
      y: this.worldY,
      centerY: this.worldY + this.baseH * 0.52,
      z: this.baseZ,
      width: this.baseW,
      height: this.baseH,
    };
  }

  public triggerPostureFlash(colorHex?: string): void {
    this.postureFlashTimer = 0.65;
    if (colorHex) {
      this.lastPostureColor = colorHex;
      if (this.postureRingMat) {
        this.postureRingMat.color.set(colorHex);
      }
    }
  }

  public setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  private getSequenceDef(animId: CombatRigAnimId): CharacterSequenceDef {
    const fromManifest = this.manifest.sequences?.[animId];
    if (fromManifest && fromManifest.frames.length > 0) {
      return fromManifest;
    }
    return this.isHero ? DEFAULT_HERO_SEQUENCES[animId] : DEFAULT_ENEMY_SEQUENCES[animId];
  }

  private resolvePoseFrame(animId: CombatRigAnimId, timerSec: number): string {
    const seq = this.getSequenceDef(animId);
    const validFrames = seq.frames.filter((f) => Boolean(this.manifest.poses[f]));
    if (validFrames.length === 0) {
      // Backwards-compatible fallback to classic 6-pose keys
      if (animId === 'defeat_dissolve' && this.manifest.poses.death) return 'death';
      if (animId === 'stagger_loop' && this.manifest.poses.stagger) return 'stagger';
      if (animId === 'hurt_recoil' && this.manifest.poses.hurt) return 'hurt';
      if (animId === 'parry_block' && this.manifest.poses.parry) return 'parry';
      if (animId === 'dodge_ghost' && this.manifest.poses.dodge) return 'dodge';
      if ((animId === 'strike_1' || animId === 'strike_2' || animId === 'cast_release') && this.manifest.poses.strike) {
        return 'strike';
      }
      if ((animId === 'windup' || animId === 'dash_in' || animId === 'cast_channel') && this.manifest.poses.windup) {
        return 'windup';
      }
      return 'idle';
    }
    if (validFrames.length === 1) return validFrames[0];
    const fps = Math.max(0.5, seq.fps || 6);
    const rawIdx = Math.floor(Math.max(0, timerSec) * fps);
    const idx = seq.loop ? rawIdx % validFrames.length : Math.min(validFrames.length - 1, rawIdx);
    return validFrames[idx];
  }

  private applyPoseUv(poseName: string): void {
    const resolved = this.manifest.poses[poseName] ? poseName : 'idle';
    if (this.currentFramePose === resolved) return;
    this.currentFramePose = resolved;
    const rect = this.manifest.poses[resolved]?.uv ?? [0, 0, 1, 1];
    const [u, v, w, h] = rect;

    // flipY = false contract: PlaneGeometry top vertices (0,1) -> v, bottom (2,3) -> v + h
    const uvAttr = this.geom.attributes.uv as THREE.BufferAttribute;
    uvAttr.setXY(0, u, v);
    uvAttr.setXY(1, u + w, v);
    uvAttr.setXY(2, u, v + h);
    uvAttr.setXY(3, u + w, v + h);
    uvAttr.needsUpdate = true;

    const boundsU = this.mat.uniforms.uUvBounds.value as THREE.Vector4;
    boundsU.set(u, v, u + w, v + h);
    const rimOffU = this.mat.uniforms.uRimOffset.value as THREE.Vector2;
    rimOffU.set(this.rimDir * w * 0.022, -h * 0.015);
  }

  private spawnAfterimageGhost(colorHex: string, opacity: number, maxAge: number): void {
    // Find inactive slot or oldest slot in fixed pool
    let slot = this.ghosts[0];
    for (let i = 0; i < this.ghosts.length; i++) {
      if (!this.ghosts[i].active) {
        slot = this.ghosts[i];
        break;
      }
      if (this.ghosts[i].age > slot.age) {
        slot = this.ghosts[i];
      }
    }

    // Copy current frame UV onto ghost plane
    const srcUv = this.geom.attributes.uv as THREE.BufferAttribute;
    const dstUv = slot.geom.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < 4; k++) {
      dstUv.setXY(k, srcUv.getX(k), srcUv.getY(k));
    }
    dstUv.needsUpdate = true;

    slot.mesh.position.set(this.mesh.position.x, this.mesh.position.y, this.mesh.position.z - 0.04);
    slot.mesh.rotation.z = this.mesh.rotation.z;
    slot.mesh.scale.copy(this.mesh.scale);
    slot.mesh.visible = true;
    (slot.mat.uniforms.uGhostColor.value as THREE.Color).set(colorHex);
    slot.mat.uniforms.uOpacity.value = opacity;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.active = true;
  }

  private updateGhosts(dt: number, dir: number): void {
    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      if (!g.active) continue;
      g.age += dt;
      if (g.age >= g.maxAge) {
        g.active = false;
        g.mesh.visible = false;
        g.mat.uniforms.uOpacity.value = 0;
        continue;
      }
      const life = 1 - g.age / g.maxAge;
      g.mat.uniforms.uOpacity.value = life * life * 0.56;
      // Subtle trailing drift behind motion direction
      g.mesh.position.x -= dir * dt * 0.45;
    }
  }

  public update(input: CombatRigStepInput): void {
    const {
      animId,
      cinFwd,
      cinJumpY,
      hitFlash,
      isDead,
      isBroken = false,
      postureAuraColor,
      postureId,
      deckOffsetX = 0,
      deckOffsetY = 0,
      deckRollRad = 0,
      dt,
      elapsedSec,
    } = input;

    const dir = this.isHero ? 1 : -1;

    // Detect posture change on hero to trigger luminous ground aura flare
    if (this.isHero) {
      if (postureId && postureId !== this.lastPostureId) {
        if (this.lastPostureId !== '') {
          this.postureFlashTimer = 0.72;
        }
        this.lastPostureId = postureId;
      }
      if (postureAuraColor && postureAuraColor !== this.lastPostureColor) {
        this.lastPostureColor = postureAuraColor;
        if (this.postureRingMat) {
          this.postureRingMat.color.set(postureAuraColor);
        }
      }
    }

    // Track state transitions
    if (animId !== this.currentAnim) {
      this.currentAnim = animId;
      this.animTimer = 0;
      this.hitStopTriggered = false;
      if (animId === 'hurt_recoil') {
        this.localHitStopTimer = Math.max(this.localHitStopTimer, 0.055);
      } else if (animId === 'parry_block') {
        this.localHitStopTimer = Math.max(this.localHitStopTimer, 0.05);
      } else if (animId === 'dodge_ghost') {
        this.spawnAfterimageGhost('#5ef4ed', 0.58, 0.30);
        this.ghostSpawnAccum = 0;
      } else if (animId === 'posture_shift' && this.isHero) {
        this.postureFlashTimer = 0.72;
      }
    }

    if (hitFlash > 0 && this.prevHitFlash <= 0) {
      this.localHitStopTimer = Math.max(this.localHitStopTimer, 0.055);
    }
    this.prevHitFlash = hitFlash;

    let frozen = false;
    if (this.localHitStopTimer > 0) {
      this.localHitStopTimer = Math.max(0, this.localHitStopTimer - dt);
      frozen = true;
    } else {
      this.animTimer += dt;
    }

    if (isDead) {
      this.defeatTimer = Math.min(2.0, this.defeatTimer + dt);
    } else {
      this.defeatTimer = 0;
    }

    // Select multi-frame pose cell from manifest sequence
    const framePose = this.resolvePoseFrame(animId, this.animTimer);
    this.applyPoseUv(framePose);

    const pt = this.animTimer;
    const cinDamp = 1.0 - Math.min(1, Math.max(0, (Math.abs(cinFwd) - 0.5) / 2.0)) * 0.68;
    const maxStrike = (this.isHero ? 1.85 : 1.45) * cinDamp;

    // Baseline volume-preserving breathing & subtle organic torso bob
    const breatheWave = Math.sin(elapsedSec * (this.isHero ? 2.45 : 2.1) + this.phase);
    let targetX = 0;
    let targetY = Math.max(0, breatheWave) * 0.018;
    let targetSX = 1.0 - breatheWave * 0.013;
    let targetSY = 1.0 + breatheWave * 0.024;
    let targetTilt =
      Math.sin(elapsedSec * 1.75 + this.phase) * 0.02 +
      Math.sin(elapsedSec * 3.4 + this.phase * 1.3) * 0.006;
    let targetShear = 0;
    let capeSway = 1.0;

    if (isDead || animId === 'defeat_dissolve') {
      const dissolveProg = Math.min(1, this.defeatTimer / 1.15);
      targetSX = 1.05;
      targetSY = this.manifest.poses.death ? 0.94 : 0.62;
      targetY = -0.14 * dissolveProg;
      targetTilt = this.manifest.poses.death ? -0.05 * dir : -0.22 * dir;
      targetShear = -0.06 * dir * dissolveProg;
      capeSway = 0.12;
    } else if (animId === 'dash_in') {
      const e = easeOutQuart(pt / 0.16);
      targetX = 0.65 * dir * e * cinDamp;
      targetY = Math.sin(Math.min(1, pt / 0.22) * Math.PI) * 0.14;
      targetSX = 1.08;
      targetSY = 0.93;
      targetTilt = -0.12 * dir * e;
      targetShear = 0.16 * this.baseScaleSign * dir * e;
      capeSway = 2.4;
      this.ghostSpawnAccum += dt;
      if (this.ghostSpawnAccum >= 0.055) {
        this.ghostSpawnAccum = 0;
        this.spawnAfterimageGhost(this.isHero ? this.lastPostureColor : '#5ef4ed', 0.42, 0.22);
      }
    } else if (animId === 'windup') {
      const e = easeOutCubic(pt / 0.18);
      targetX = -0.42 * dir * e;
      targetSX = 1.0 + 0.065 * e;
      targetSY = 1.0 - 0.075 * e;
      targetTilt = 0.088 * dir * e + Math.sin(elapsedSec * 26.0) * 0.012;
      targetShear = -0.11 * this.baseScaleSign * dir * e;
      capeSway = 1.75;
    } else if (animId === 'strike_1' || animId === 'strike_2') {
      capeSway = 2.1;
      const isSecond = animId === 'strike_2';
      if (!isSecond && pt < 0.065) {
        const e = easeOutCubic(pt / 0.065);
        targetX = -0.48 * dir * e;
        targetSX = 1.0 + 0.07 * e;
        targetSY = 1.0 - 0.08 * e;
        targetTilt = 0.095 * dir * e;
        targetShear = -0.10 * this.baseScaleSign * dir * e;
      } else if (!isSecond && pt < 0.16) {
        const e = easeOutQuart((pt - 0.065) / 0.095);
        targetX = (-0.48 + (0.48 + maxStrike) * e) * dir;
        targetSX = 1.08 + 0.05 * Math.sin(e * Math.PI);
        targetSY = 0.91 + 0.02 * e;
        targetTilt = -0.15 * dir * (0.4 + 0.6 * e);
        targetShear = 0.18 * this.baseScaleSign * dir * e;
      } else if (pt < 0.23) {
        if (!this.hitStopTriggered) {
          this.hitStopTriggered = true;
          this.localHitStopTimer = Math.max(this.localHitStopTimer, 0.05);
        }
        targetX = (maxStrike + (isSecond ? 0.28 : 0)) * dir;
        targetSX = 1.1;
        targetSY = 0.91;
        targetTilt = -0.15 * dir;
        targetShear = 0.14 * this.baseScaleSign * dir;
      } else {
        const s = Math.min(1, (pt - 0.23) / 0.28);
        const rebound = Math.sin(s * Math.PI) * (1 - s);
        targetX = maxStrike * (1 - 0.24 * easeOutCubic(s)) * dir;
        targetSX = 1.0 - rebound * 0.06;
        targetSY = 1.0 + rebound * 0.065;
        targetTilt = -0.13 * dir * (1 - easeOutCubic(s)) + rebound * 0.045 * dir;
        targetShear = 0.08 * this.baseScaleSign * dir * (1 - easeOutCubic(s));
      }
    } else if (animId === 'cast_channel') {
      const pulse = Math.sin(elapsedSec * 5.8 + this.phase);
      targetX = 0.14 * dir;
      targetY = 0.14 + pulse * 0.045;
      targetSX = 0.985 - pulse * 0.015;
      targetSY = 1.04 + pulse * 0.022;
      targetTilt = -0.032 * dir + Math.cos(elapsedSec * 4.2) * 0.012;
      targetShear = -0.04 * this.baseScaleSign * dir;
      capeSway = 2.2;
    } else if (animId === 'cast_release') {
      const e = easeOutQuart(pt / 0.14);
      targetX = 0.42 * dir * e;
      targetY = 0.16 * (1 - easeOutCubic(pt / 0.28));
      targetSX = 1.06 - 0.04 * e;
      targetSY = 1.02 + 0.04 * Math.sin(Math.min(1, pt / 0.18) * Math.PI);
      targetTilt = -0.09 * dir * e;
      targetShear = 0.11 * this.baseScaleSign * dir * e;
      capeSway = 2.3;
    } else if (animId === 'parry_block') {
      const recoil = Math.exp(-pt * 9.0);
      const e = easeOutCubic(pt / 0.09);
      targetX = (0.32 * e - 0.22 * recoil) * dir;
      targetSX = 1.05 + 0.05 * recoil;
      targetSY = 0.95 - 0.04 * recoil;
      targetTilt = (-0.06 + 0.09 * recoil) * dir;
      targetShear = -0.09 * this.baseScaleSign * dir * recoil;
      capeSway = 1.6;
    } else if (animId === 'dodge_ghost') {
      const e = easeOutCubic(pt / 0.13);
      targetX = -1.08 * dir * e;
      targetY = Math.sin(Math.min(1, pt / 0.24) * Math.PI) * 0.18;
      targetSX = 1.05;
      targetSY = 0.93;
      targetTilt = 0.13 * dir * e;
      targetShear = -0.17 * this.baseScaleSign * dir * e;
      capeSway = 2.5;
      this.ghostSpawnAccum += dt;
      if (this.ghostSpawnAccum >= 0.045 && pt < 0.24) {
        this.ghostSpawnAccum = 0;
        this.spawnAfterimageGhost('#5ef4ed', 0.54, 0.28);
      }
    } else if (animId === 'hurt_recoil') {
      const decay = Math.exp(-pt * 6.8);
      targetX = -0.64 * dir * (0.42 + 0.58 * decay);
      targetSX = 1.0 + 0.09 * decay;
      targetSY = 1.0 - 0.10 * decay;
      targetTilt = 0.15 * dir * (0.38 + 0.62 * decay);
      targetShear = -0.15 * this.baseScaleSign * dir * decay;
      capeSway = 1.7;
    } else if (animId === 'stagger_loop') {
      const wob = Math.sin(elapsedSec * 5.2 + this.phase);
      targetX = -0.3 * dir + wob * 0.06;
      targetSX = 1.04;
      targetSY = 0.92 + Math.cos(elapsedSec * 5.2 + this.phase) * 0.025;
      targetTilt = 0.10 * dir + wob * 0.045;
      targetShear = -0.07 * this.baseScaleSign * dir + wob * 0.03;
      capeSway = 0.7;
    } else if (animId === 'posture_shift') {
      const pulse = Math.sin(Math.min(1, pt / 0.34) * Math.PI);
      targetX = 0.18 * dir * pulse;
      targetY = 0.16 * pulse;
      targetSX = 0.97 + 0.08 * pulse;
      targetSY = 1.06 * (1 - 0.03 * (1 - pulse));
      targetTilt = -0.05 * dir * pulse;
      capeSway = 2.4;
    }

    const blendSpeed =
      animId === 'strike_1' || animId === 'strike_2' || animId === 'dash_in' || animId === 'dodge_ghost'
        ? 28
        : 14;
    const blend = frozen ? 1.0 : Math.min(1, dt * blendSpeed);
    if (!frozen) {
      this.animOffsetX += (targetX - this.animOffsetX) * blend;
      this.animOffsetY += (targetY - this.animOffsetY) * blend;
      this.scaleXMult += (targetSX - this.scaleXMult) * blend;
      this.scaleYMult += (targetSY - this.scaleYMult) * blend;
      this.tiltZ += (targetTilt - this.tiltZ) * blend;
      this.shearX += (targetShear - this.shearX) * blend;
    } else {
      this.scaleXMult = targetSX;
      this.scaleYMult = targetSY;
      this.tiltZ = targetTilt;
      this.shearX = targetShear;
    }

    const shakeAmp = frozen ? 0.052 : hitFlash > 0 ? 0.042 : 0;
    const shakeX = shakeAmp > 0 ? Math.sin(elapsedSec * 97.0 + this.phase) * shakeAmp : 0;
    const shakeY = shakeAmp > 0 ? Math.cos(elapsedSec * 113.0 + this.phase) * shakeAmp * 0.45 : 0;

    const totalJumpY = Math.max(0, cinJumpY * 0.6 + this.animOffsetY);
    const totalX = cinFwd * 1.15 * dir + this.animOffsetX + deckOffsetX;
    this.worldX = this.baseX + totalX;
    this.worldY = this.baseY + deckOffsetY;

    this.mesh.position.set(
      this.worldX + shakeX,
      this.worldY + totalJumpY + (this.animOffsetY < 0 ? this.animOffsetY : 0) + shakeY,
      this.baseZ
    );
    this.mesh.rotation.z = this.tiltZ + deckRollRad * 0.55;
    this.mesh.scale.set(
      this.baseW * this.baseScaleSign * this.scaleXMult,
      this.baseH * this.scaleYMult,
      1
    );

    // Dynamic contact shadow scales & fades cleanly with altitude
    const shadowScale = 1.0 / (1.0 + totalJumpY * 0.24);
    this.shadow.position.set(this.worldX, this.worldY + 0.06, 0.24);
    this.shadow.rotation.z = deckRollRad * 0.55;
    this.shadow.scale.set(this.scaleXMult * shadowScale, shadowScale, 1);
    const defeatFade = isDead ? Math.max(0, 1 - this.defeatTimer / 1.1) : 1;
    this.shadowMat.opacity = Math.max(0.08, 0.72 * shadowScale * defeatFade);

    // Hero Posture Aura ground ring
    if (this.postureRing && this.postureRingMat) {
      if (this.postureFlashTimer > 0) {
        this.postureFlashTimer = Math.max(0, this.postureFlashTimer - dt);
      }
      const flashFrac = this.postureFlashTimer / 0.72;
      const pulse = 1.0 + Math.sin(elapsedSec * 3.2) * 0.04 + flashFrac * 0.32;
      this.postureRing.position.set(this.worldX, this.worldY + 0.09, 0.28);
      this.postureRing.rotation.z = deckRollRad * 0.55;
      this.postureRing.scale.set(pulse, pulse, 1);
      // Subtle UV spin is simulated cleanly via opacity breath & scale shimmer while keeping ellipse aligned to floor
      this.postureRingMat.opacity = Math.min(
        0.95,
        (0.42 + Math.sin(elapsedSec * 2.8) * 0.08 + flashFrac * 0.52) * defeatFade
      );
      this.postureRing.visible = !isDead;
    }

    // Update shader uniforms
    const u = this.mat.uniforms;
    u.uTime.value = elapsedSec;
    u.uCapeSway.value = capeSway;
    u.uShearX.value = this.shearX;

    const dissolve = isDead ? Math.max(0, Math.min(1, (this.defeatTimer - 0.18) / 1.05)) : 0;
    u.uDissolve.value = dissolve;
    u.uOpacity.value = isDead ? Math.max(0, 1 - Math.max(0, (this.defeatTimer - 0.75) / 0.65)) : 1.0;

    const colU = u.uColor.value as THREE.Color;
    const rimColU = u.uRimColor.value as THREE.Color;
    const flashColU = u.uHitFlashColor.value as THREE.Color;

    const activeHitFlash =
      animId === 'hurt_recoil'
        ? Math.max(hitFlash > 0 ? Math.min(1, hitFlash * 3.0) : 0, Math.exp(-pt * 7.0) * 0.85)
        : Math.min(1, hitFlash * 3.2);
    u.uHitFlash.value = activeHitFlash;

    if (animId === 'hurt_recoil' || activeHitFlash > 0.1) {
      colU.set(this.isHero ? '#ff9b87' : '#ffe8cc');
      rimColU.set(this.isHero ? '#ff7d6b' : '#ffd08a');
      flashColU.set(this.isHero ? '#ff6a5e' : '#fff6e4');
      u.uRimStrength.value = 0.76;
    } else if (animId === 'parry_block') {
      colU.set('#fff2bd');
      rimColU.set('#f4c462');
      u.uRimStrength.value = 0.82;
    } else if (animId === 'cast_channel' || animId === 'cast_release') {
      colU.set('#eefcfb');
      rimColU.set(this.isHero ? this.lastPostureColor : '#5ef4ed');
      u.uRimStrength.value = 0.74;
    } else if (animId === 'posture_shift') {
      colU.set('#fff8e0');
      rimColU.set(this.isHero ? this.lastPostureColor : '#ffb464');
      u.uRimStrength.value = 0.86;
    } else if (animId === 'stagger_loop' || isBroken) {
      colU.set('#8cf0ea');
      rimColU.set('#5ef4ed');
      u.uRimStrength.value = 0.74;
    } else if (animId === 'windup' && !this.isHero) {
      colU.set('#ffc19e');
      rimColU.set('#ff9b5e');
      u.uRimStrength.value = 0.7;
    } else {
      colU.set('#ffffff');
      rimColU.copy(this.baseRimColor);
      u.uRimStrength.value =
        animId === 'strike_1' || animId === 'strike_2' || animId === 'dash_in' ? 0.64 : 0.44;
    }

    this.updateGhosts(dt, dir);
  }

  public dispose(): void {
    this.geom.dispose();
    this.mat.dispose();
    this.shadowGeom.dispose();
    this.shadowMat.dispose();
    if (this.postureRingGeom) this.postureRingGeom.dispose();
    if (this.postureRingMat) this.postureRingMat.dispose();
    for (let i = 0; i < this.ghosts.length; i++) {
      this.ghosts[i].geom.dispose();
      this.ghosts[i].mat.dispose();
    }
    this.root.clear();
  }
}
