import * as THREE from 'three';
import {
  COMBAT_DOMAINS,
  type CombatDomainId,
  type CombatVfxId,
} from '../../config/combatDomains';
import { runtimeState } from '../../state/gameStore';
import { assetCache } from '../world/assetCache';

// ============================================================================
// PENN-AR-BED PHASE 1.3 — 2.5D FRANCO-BELGIAN BD COMBAT VFX SYSTEM
// Pre-allocated pooled quad emitters consuming `public/fx/combat_vfx_atlas.webp`
// & `public/fx/combat_vfx_atlas.json` (with graceful procedural canvas fallback).
//   - Zero per-frame allocations (60 FPS stable)
//   - Distinct visual signature for all 30 CombatVfxId values
//   - Strictly ordered (renderOrder <= 9.6) BEHIND stage telegraph/QTE overlays
//   - Clean .dispose() freeing all GPU geometries & materials
// ============================================================================

export type VfxSpriteKey =
  | 'slash_standard'
  | 'slash_heavy'
  | 'slash_flurry'
  | 'granite_obelisk'
  | 'granite_shard'
  | 'seismic_crack'
  | 'sea_wave_crest'
  | 'brine_spray'
  | 'storm_lightning'
  | 'wind_gust'
  | 'hearth_flame'
  | 'ember_burst'
  | 'runic_seal'
  | 'shadow_briars'
  | 'spectral_wisp'
  | 'bell_wave'
  | 'impact_starburst'
  | 'shockwave_ring'
  | 'speed_lines'
  | 'parry_spark'
  | 'aegis_ward'
  | 'ship_harpoon'
  | 'fanal_flare'
  | 'telegraph_hex'
  | 'ono_kraak'
  | 'ono_zing'
  | 'ono_boum'
  | 'ono_bris';

export interface CombatVfxAtlasSpriteDef {
  uv: [number, number, number, number]; // [u0, v0, u1, v1] top-left origin
  px: [number, number, number, number];
  pivot: [number, number];
}

export interface CombatVfxAtlasManifest {
  version: number;
  uvOrigin: 'top-left';
  width: number;
  height: number;
  sprites: Record<string, CombatVfxAtlasSpriteDef>;
}

export interface VfxTargetPoint {
  x: number;
  y: number; // ground / foot y
  centerY: number; // torso center y
  alive: boolean;
}

export interface CombatVfxStageAnchors {
  hero: VfxTargetPoint;
  enemies: ReadonlyArray<VfxTargetPoint>;
  stageCenter: { x: number; y: number };
}

export interface CombatVfxQueueEvent {
  id: number;
  vfxId: CombatVfxId;
  domain: CombatDomainId;
  target: 'hero' | 'enemy0' | 'enemy1' | 'enemy2' | 'all_enemies' | 'stage';
  colorHex?: string;
  intensity?: number;
  label?: string;
}

interface VfxParticleSlot {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  active: boolean;
  delay: number;
  age: number;
  duration: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  arcLift: number;
  z: number;
  startScaleX: number;
  startScaleY: number;
  endScaleX: number;
  endScaleY: number;
  startRot: number;
  endRot: number;
  maxOpacity: number;
  fadeInFrac: number;
  fadeOutFrac: number;
  easeKind: 0 | 1 | 2; // 0 = easeOutCubic, 1 = linear, 2 = easeOutBack pop
  gravity: number;
  vy: number;
  flipX: boolean;
}

interface SpawnParticleOpts {
  sprite: VfxSpriteKey;
  x: number;
  y: number;
  endX?: number;
  endY?: number;
  arcLift?: number;
  z?: number;
  renderOrder?: number;
  delay?: number;
  duration: number;
  startScaleX: number;
  startScaleY?: number;
  endScaleX?: number;
  endScaleY?: number;
  startRot?: number;
  endRot?: number;
  tintHex?: string;
  maxOpacity?: number;
  fadeInFrac?: number;
  fadeOutFrac?: number;
  easeKind?: 0 | 1 | 2;
  gravity?: number;
  vy?: number;
  flipX?: boolean;
}

const VFX_POOL_SIZE = 72;

const VFX_VERTEX = /* glsl */ `
  uniform vec4 uUvRect; // u0, v0, u1, v1 (top-left origin, flipY=false)
  uniform float uFlipX;
  varying vec2 vUv;

  void main() {
    float lx = uFlipX > 0.5 ? (1.0 - uv.x) : uv.x;
    // Standard PlaneGeometry has uv.y = 1 at top edge, 0 at bottom edge
    float ly = 1.0 - uv.y;
    vUv = vec2(
      mix(uUvRect.x, uUvRect.z, lx),
      mix(uUvRect.y, uUvRect.w, ly)
    );
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const VFX_FRAGMENT = /* glsl */ `
  uniform sampler2D tAtlas;
  uniform vec3 uTint;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(tAtlas, vUv);
    float a = tex.a * uOpacity;
    if (a < 0.015) discard;
    // Preserve deep #0d1114 BD ink outlines while tinting highlights/cores cleanly
    float lum = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    float inkMask = smoothstep(0.06, 0.22, lum);
    vec3 tinted = mix(tex.rgb, tex.rgb * uTint, inkMask);
    gl_FragColor = vec4(tinted, a);
  }
`;

function createFallbackVfxTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = 64;
    const cy = 64;
    ctx.strokeStyle = '#0d1114';
    ctx.fillStyle = '#f8f2e4';
    ctx.lineWidth = 6;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 === 0 ? 54 : 22;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function easeOutCubic(t: number): number {
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u * u;
}

function easeOutBack(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export class CombatVfxSystem {
  public readonly group: THREE.Group;

  private readonly sharedGeom: THREE.PlaneGeometry;
  private readonly fallbackTex: THREE.CanvasTexture;
  private readonly pool: VfxParticleSlot[] = [];

  private atlasTexture: THREE.Texture;
  private atlasManifest: CombatVfxAtlasManifest | null = null;
  private atlasLoaded = false;
  private atlasLoading = false;
  private disposed = false;
  private cursor = 0;
  private lastDrainedId = 0;

  constructor() {
    this.group = new THREE.Group();
    this.sharedGeom = new THREE.PlaneGeometry(1, 1);
    this.fallbackTex = createFallbackVfxTexture();
    this.atlasTexture = this.fallbackTex;

    for (let i = 0; i < VFX_POOL_SIZE; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          tAtlas: { value: this.atlasTexture },
          uUvRect: { value: new THREE.Vector4(0, 0, 1, 1) },
          uTint: { value: new THREE.Color('#ffffff') },
          uOpacity: { value: 0 },
          uFlipX: { value: 0 },
        },
        vertexShader: VFX_VERTEX,
        fragmentShader: VFX_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });

      const mesh = new THREE.Mesh(this.sharedGeom, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 8.5;
      this.group.add(mesh);

      this.pool.push({
        mesh,
        mat,
        active: false,
        delay: 0,
        age: 0,
        duration: 0.4,
        startX: 0,
        startY: 0,
        endX: 0,
        endY: 0,
        arcLift: 0,
        z: 0.9,
        startScaleX: 1,
        startScaleY: 1,
        endScaleX: 1,
        endScaleY: 1,
        startRot: 0,
        endRot: 0,
        maxOpacity: 1,
        fadeInFrac: 0.12,
        fadeOutFrac: 0.35,
        easeKind: 0,
        gravity: 0,
        vy: 0,
        flipX: false,
      });
    }
  }

  /**
   * Lazily loads `public/fx/combat_vfx_atlas.webp` & `.json` via `assetCache`.
   * Safe to call repeatedly; gracefully falls back to procedural starburst if unavailable.
   */
  public ensureLoaded(): void {
    if (this.atlasLoaded || this.atlasLoading || this.disposed) return;
    this.atlasLoading = true;
    void Promise.all([
      assetCache.loadJson<CombatVfxAtlasManifest>('fx/combat_vfx_atlas.json'),
      assetCache.loadTexture('fx/combat_vfx_atlas.webp', {
        colorKind: 'srgb',
        generateMipmaps: false,
      }),
    ])
      .then(([manifest, tex]) => {
        if (this.disposed) return;
        this.atlasManifest = manifest;
        this.atlasTexture = tex;
        this.atlasLoaded = true;
        this.atlasLoading = false;
        for (let i = 0; i < this.pool.length; i++) {
          this.pool[i].mat.uniforms.tAtlas.value = tex;
        }
      })
      .catch(() => {
        this.atlasLoading = false;
      });
  }

  public getAtlasTexture(): THREE.Texture {
    return this.atlasTexture;
  }

  public getSpriteUv(sprite: VfxSpriteKey): [number, number, number, number] {
    const def = this.atlasManifest?.sprites?.[sprite];
    if (def?.uv) return def.uv;
    return [0, 0, 1, 1];
  }

  public clearAll(): void {
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      p.active = false;
      p.mesh.visible = false;
      p.mat.uniforms.uOpacity.value = 0;
    }
  }

  private allocateSlot(): VfxParticleSlot {
    for (let i = 0; i < this.pool.length; i++) {
      const idx = (this.cursor + i) % this.pool.length;
      if (!this.pool[idx].active) {
        this.cursor = (idx + 1) % this.pool.length;
        return this.pool[idx];
      }
    }
    const recycled = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    return recycled;
  }

  public spawnSprite(opts: SpawnParticleOpts): void {
    const slot = this.allocateSlot();
    const [u0, v0, u1, v1] = this.getSpriteUv(opts.sprite);
    (slot.mat.uniforms.uUvRect.value as THREE.Vector4).set(u0, v0, u1, v1);
    (slot.mat.uniforms.uTint.value as THREE.Color).set(opts.tintHex ?? '#ffffff');
    slot.mat.uniforms.uFlipX.value = opts.flipX ? 1 : 0;
    slot.mat.uniforms.uOpacity.value = 0;

    slot.active = true;
    slot.delay = Math.max(0, opts.delay ?? 0);
    slot.age = 0;
    slot.duration = Math.max(0.06, opts.duration);
    slot.startX = opts.x;
    slot.startY = opts.y;
    slot.endX = opts.endX ?? opts.x;
    slot.endY = opts.endY ?? opts.y;
    slot.arcLift = opts.arcLift ?? 0;
    slot.z = opts.z ?? 0.92;
    slot.startScaleX = opts.startScaleX;
    slot.startScaleY = opts.startScaleY ?? opts.startScaleX;
    slot.endScaleX = opts.endScaleX ?? opts.startScaleX;
    slot.endScaleY = opts.endScaleY ?? slot.startScaleY;
    slot.startRot = opts.startRot ?? 0;
    slot.endRot = opts.endRot ?? slot.startRot;
    slot.maxOpacity = opts.maxOpacity ?? 0.98;
    slot.fadeInFrac = opts.fadeInFrac ?? 0.12;
    slot.fadeOutFrac = opts.fadeOutFrac ?? 0.34;
    slot.easeKind = opts.easeKind ?? 0;
    slot.gravity = opts.gravity ?? 0;
    slot.vy = opts.vy ?? 0;
    slot.flipX = Boolean(opts.flipX);

    // Strictly cap renderOrder <= 9.6 so foreground Telegraphs/QTE (14+) stay 100% crisp
    slot.mesh.renderOrder = Math.min(9.6, opts.renderOrder ?? 8.5);
    slot.mesh.position.set(slot.startX, slot.startY, slot.z);
    slot.mesh.rotation.z = slot.startRot;
    slot.mesh.scale.set(slot.startScaleX, slot.startScaleY, 1);
    slot.mesh.visible = slot.delay <= 0;
  }

  private resolveTargetPoints(
    target: CombatVfxQueueEvent['target'],
    anchors: CombatVfxStageAnchors
  ): VfxTargetPoint[] {
    if (target === 'hero') return [anchors.hero];
    if (target === 'stage') {
      return [
        {
          x: anchors.stageCenter.x,
          y: anchors.stageCenter.y - 0.9,
          centerY: anchors.stageCenter.y,
          alive: true,
        },
      ];
    }
    if (target === 'all_enemies') {
      const living = anchors.enemies.filter((e) => e.alive);
      if (living.length > 0) return living;
      return anchors.enemies.length > 0 ? [anchors.enemies[0]] : [anchors.hero];
    }
    const idx = target === 'enemy0' ? 0 : target === 'enemy1' ? 1 : 2;
    const picked = anchors.enemies[idx] ?? anchors.enemies[0];
    return picked ? [picked] : [anchors.hero];
  }

  /**
   * Emits a distinct hand-inked Franco-Belgian BD visual choreography for EVERY `CombatVfxId`.
   */
  public triggerEvent(ev: CombatVfxQueueEvent, anchors: CombatVfxStageAnchors): void {
    this.ensureLoaded();
    const domainMeta = COMBAT_DOMAINS[ev.domain] ?? COMBAT_DOMAINS.granit;
    const tint = ev.colorHex || domainMeta.glowHex;
    const baseColor = domainMeta.colorHex;
    const inten = Math.max(0.75, Math.min(1.65, ev.intensity ?? 1.0));
    const targets = this.resolveTargetPoints(ev.target, anchors);
    const primary = targets[0];
    const hero = anchors.hero;
    const stage = anchors.stageCenter;

    switch (ev.vfxId) {
      // ---- 5 DOMAIN BASIC SLASHES ----
      case 'slash_granit': {
        this.spawnSprite({
          sprite: 'slash_heavy',
          x: primary.x - 0.25,
          y: primary.centerY,
          duration: 0.34,
          startScaleX: 1.9 * inten,
          endScaleX: 3.1 * inten,
          startRot: 0.55,
          endRot: -0.75,
          tintHex: tint,
          renderOrder: 8.8,
        });
        this.spawnSprite({
          sprite: 'shockwave_ring',
          x: primary.x,
          y: primary.centerY,
          duration: 0.38,
          startScaleX: 0.7,
          endScaleX: 2.5 * inten,
          tintHex: baseColor,
          renderOrder: 8.3,
        });
        for (let i = 0; i < 3; i++) {
          const ang = -0.6 + i * 0.65;
          this.spawnSprite({
            sprite: 'granite_shard',
            x: primary.x,
            y: primary.centerY - 0.2,
            endX: primary.x + Math.cos(ang) * (1.3 + i * 0.25),
            endY: primary.centerY + 0.5 + i * 0.15,
            duration: 0.48,
            startScaleX: 0.75 * inten,
            endScaleX: 0.35,
            startRot: i * 1.1,
            endRot: i * 1.1 + 2.4,
            gravity: 6.5,
            vy: 2.4,
            renderOrder: 8.6,
          });
        }
        break;
      }

      case 'slash_ecume': {
        this.spawnSprite({
          sprite: 'slash_standard',
          x: primary.x - 0.2,
          y: primary.centerY + 0.08,
          duration: 0.3,
          startScaleX: 1.8 * inten,
          endScaleX: 3.0 * inten,
          startRot: -0.5,
          endRot: 0.85,
          tintHex: tint,
          renderOrder: 8.8,
        });
        this.spawnSprite({
          sprite: 'brine_spray',
          x: primary.x - 0.1,
          y: primary.centerY - 0.1,
          endX: primary.x + 0.85,
          endY: primary.centerY + 0.45,
          duration: 0.42,
          startScaleX: 1.15 * inten,
          endScaleX: 2.25 * inten,
          startRot: -0.25,
          endRot: 0.15,
          renderOrder: 8.6,
        });
        break;
      }

      case 'slash_tempete': {
        this.spawnSprite({
          sprite: 'slash_standard',
          x: primary.x - 0.15,
          y: primary.centerY,
          duration: 0.26,
          startScaleX: 1.85 * inten,
          endScaleX: 3.05 * inten,
          startRot: 0.7,
          endRot: -0.95,
          tintHex: tint,
          renderOrder: 8.9,
        });
        this.spawnSprite({
          sprite: 'storm_lightning',
          x: primary.x + 0.1,
          y: primary.centerY + 0.35,
          duration: 0.32,
          startScaleX: 1.2 * inten,
          startScaleY: 2.1 * inten,
          endScaleX: 1.5 * inten,
          endScaleY: 2.4 * inten,
          startRot: 0.18,
          endRot: -0.1,
          renderOrder: 8.8,
        });
        this.spawnSprite({
          sprite: 'wind_gust',
          x: primary.x,
          y: primary.centerY,
          duration: 0.4,
          startScaleX: 0.9,
          endScaleX: 2.3 * inten,
          startRot: 0,
          endRot: 2.8,
          tintHex: tint,
          renderOrder: 8.4,
        });
        break;
      }

      case 'slash_foyer': {
        this.spawnSprite({
          sprite: 'slash_heavy',
          x: primary.x - 0.2,
          y: primary.centerY,
          duration: 0.32,
          startScaleX: 1.85 * inten,
          endScaleX: 3.0 * inten,
          startRot: -0.45,
          endRot: 0.8,
          tintHex: tint,
          renderOrder: 8.8,
        });
        this.spawnSprite({
          sprite: 'ember_burst',
          x: primary.x,
          y: primary.centerY,
          duration: 0.46,
          startScaleX: 0.85 * inten,
          endScaleX: 2.55 * inten,
          startRot: 0,
          endRot: 1.1,
          renderOrder: 8.7,
        });
        break;
      }

      case 'slash_voile': {
        this.spawnSprite({
          sprite: 'slash_standard',
          x: primary.x - 0.15,
          y: primary.centerY,
          duration: 0.32,
          startScaleX: 1.85 * inten,
          endScaleX: 3.05 * inten,
          startRot: 0.4,
          endRot: -0.85,
          tintHex: tint,
          renderOrder: 8.8,
        });
        this.spawnSprite({
          sprite: 'spectral_wisp',
          x: primary.x,
          y: primary.centerY - 0.1,
          endY: primary.centerY + 0.85,
          duration: 0.52,
          startScaleX: 1.1 * inten,
          endScaleX: 1.8 * inten,
          renderOrder: 8.5,
        });
        this.spawnSprite({
          sprite: 'runic_seal',
          x: primary.x,
          y: primary.y + 0.14,
          duration: 0.48,
          startScaleX: 1.4,
          startScaleY: 0.58,
          endScaleX: 2.4 * inten,
          endScaleY: 0.96 * inten,
          tintHex: '#4cf2df',
          renderOrder: 3.8,
        });
        break;
      }

      // ---- GARDE-MENHIR SKILLS ----
      case 'skill_brise_menhir': {
        this.spawnSprite({
          sprite: 'slash_heavy',
          x: primary.x - 0.15,
          y: primary.centerY + 0.35,
          duration: 0.38,
          startScaleX: 2.4 * inten,
          endScaleX: 3.8 * inten,
          startRot: 0.9,
          endRot: -0.95,
          tintHex: '#f1d08a',
          renderOrder: 9.0,
        });
        this.spawnSprite({
          sprite: 'seismic_crack',
          x: primary.x,
          y: primary.y + 0.18,
          duration: 0.72,
          startScaleX: 1.4,
          startScaleY: 0.65,
          endScaleX: 3.4 * inten,
          endScaleY: 1.45 * inten,
          renderOrder: 3.8,
        });
        this.spawnSprite({
          sprite: 'shockwave_ring',
          x: primary.x,
          y: primary.y + 0.25,
          duration: 0.45,
          startScaleX: 0.9,
          startScaleY: 0.42,
          endScaleX: 4.2 * inten,
          endScaleY: 1.75 * inten,
          tintHex: '#5ef4ed',
          renderOrder: 8.5,
        });
        for (let i = 0; i < 4; i++) {
          const sx = (i - 1.5) * 0.65;
          this.spawnSprite({
            sprite: 'granite_shard',
            x: primary.x + sx * 0.4,
            y: primary.y + 0.4,
            endX: primary.x + sx * 1.65,
            endY: primary.y + 1.55 + (i % 2) * 0.45,
            duration: 0.58,
            delay: i * 0.025,
            startScaleX: 0.95 * inten,
            endScaleX: 0.55,
            startRot: i * 0.8,
            endRot: i * 0.8 + (i % 2 === 0 ? 2.6 : -2.6),
            gravity: 7.2,
            vy: 3.0,
            renderOrder: 8.7,
          });
        }
        this.spawnSprite({
          sprite: 'ono_kraak',
          x: primary.x + 0.2,
          y: primary.centerY + 1.15,
          endY: primary.centerY + 1.55,
          duration: 0.56,
          delay: 0.04,
          startScaleX: 1.3 * inten,
          startScaleY: 0.65 * inten,
          endScaleX: 2.55 * inten,
          endScaleY: 1.28 * inten,
          startRot: -0.08,
          endRot: 0.04,
          easeKind: 2,
          renderOrder: 9.4,
        });
        break;
      }

      case 'skill_egide_granit': {
        this.spawnSprite({
          sprite: 'aegis_ward',
          x: hero.x + 0.55,
          y: hero.centerY + 0.1,
          duration: 0.72,
          startScaleX: 0.9,
          endScaleX: 2.55 * inten,
          startRot: -0.12,
          endRot: 0.06,
          easeKind: 2,
          renderOrder: 9.0,
        });
        this.spawnSprite({
          sprite: 'runic_seal',
          x: hero.x,
          y: hero.y + 0.14,
          duration: 0.82,
          startScaleX: 1.8,
          startScaleY: 0.74,
          endScaleX: 3.3 * inten,
          endScaleY: 1.35 * inten,
          tintHex: '#f1d08a',
          renderOrder: 3.8,
        });
        this.spawnSprite({
          sprite: 'shockwave_ring',
          x: hero.x + 0.35,
          y: hero.centerY,
          duration: 0.52,
          startScaleX: 0.8,
          endScaleX: 3.0 * inten,
          tintHex: '#5ef4ed',
          renderOrder: 8.6,
        });
        break;
      }

      case 'skill_seisme_alignements': {
        this.spawnSprite({
          sprite: 'speed_lines',
          x: stage.x + 0.6,
          y: stage.y,
          duration: 0.42,
          startScaleX: 7.5,
          endScaleX: 11.5,
          tintHex: '#f1d08a',
          maxOpacity: 0.62,
          renderOrder: 8.0,
        });
        for (let i = 0; i < targets.length; i++) {
          const t = targets[i];
          const delay = i * 0.07;
          this.spawnSprite({
            sprite: 'seismic_crack',
            x: t.x,
            y: t.y + 0.12,
            delay,
            duration: 0.88,
            startScaleX: 1.6,
            startScaleY: 0.7,
            endScaleX: 3.8 * inten,
            endScaleY: 1.6 * inten,
            renderOrder: 3.8,
          });
          this.spawnSprite({
            sprite: 'granite_obelisk',
            x: t.x,
            y: t.y + 0.4,
            endY: t.y + 1.85,
            delay: delay + 0.04,
            duration: 0.78,
            startScaleX: 1.6 * inten,
            startScaleY: 0.6,
            endScaleX: 2.35 * inten,
            endScaleY: 3.45 * inten,
            easeKind: 2,
            renderOrder: 8.7,
          });
          this.spawnSprite({
            sprite: 'granite_shard',
            x: t.x,
            y: t.centerY,
            endX: t.x + (i % 2 === 0 ? 1.2 : -1.2),
            endY: t.centerY + 1.4,
            delay: delay + 0.06,
            duration: 0.6,
            startScaleX: 1.15,
            endScaleX: 0.5,
            startRot: 0,
            endRot: 3.2,
            gravity: 6.8,
            vy: 2.8,
            renderOrder: 8.9,
          });
        }
        this.spawnSprite({
          sprite: 'shockwave_ring',
          x: primary.x,
          y: primary.y + 0.25,
          delay: 0.08,
          duration: 0.58,
          startScaleX: 1.2,
          startScaleY: 0.55,
          endScaleX: 6.8 * inten,
          endScaleY: 2.6 * inten,
          tintHex: '#5ef4ed',
          renderOrder: 8.6,
        });
        this.spawnSprite({
          sprite: 'ono_kraak',
          x: primary.x,
          y: primary.centerY + 1.45,
          endY: primary.centerY + 1.85,
          delay: 0.08,
          duration: 0.65,
          startScaleX: 1.6 * inten,
          startScaleY: 0.8 * inten,
          endScaleX: 3.1 * inten,
          endScaleY: 1.55 * inten,
          easeKind: 2,
          renderOrder: 9.5,
        });
        break;
      }

      // ---- PASSEUR D'ÉCUME SKILLS ----
      case 'skill_estoc_ecume': {
        this.spawnSprite({
          sprite: 'slash_flurry',
          x: primary.x - 0.1,
          y: primary.centerY + 0.08,
          duration: 0.34,
          startScaleX: 1.8 * inten,
          endScaleX: 3.3 * inten,
          startRot: -0.35,
          endRot: 0.55,
          tintHex: '#93e7ff',
          renderOrder: 8.9,
        });
        this.spawnSprite({
          sprite: 'slash_flurry',
          x: primary.x + 0.12,
          y: primary.centerY - 0.06,
          delay: 0.09,
          duration: 0.32,
          startScaleX: 1.7 * inten,
          endScaleX: 3.2 * inten,
          startRot: 0.75,
          endRot: -0.45,
          flipX: true,
          tintHex: '#38bdf8',
          renderOrder: 9.0,
        });
        this.spawnSprite({
          sprite: 'brine_spray',
          x: primary.x - 0.3,
          y: primary.centerY,
          endX: primary.x + 1.1,
          endY: primary.centerY + 0.55,
          delay: 0.05,
          duration: 0.45,
          startScaleX: 1.3 * inten,
          endScaleX: 2.6 * inten,
          renderOrder: 8.7,
        });
        this.spawnSprite({
          sprite: 'ono_zing',
          x: primary.x + 0.25,
          y: primary.centerY + 1.1,
          endY: primary.centerY + 1.45,
          delay: 0.08,
          duration: 0.5,
          startScaleX: 1.2 * inten,
          startScaleY: 0.6 * inten,
          endScaleX: 2.35 * inten,
          endScaleY: 1.18 * inten,
          easeKind: 2,
          renderOrder: 9.4,
        });
        break;
      }

      case 'skill_harpon_abysses': {
        const dx = primary.x - (hero.x + 0.6);
        const dy = primary.centerY - hero.centerY;
        const flightAngle = Math.atan2(dy, dx) - Math.PI * 0.25;
        this.spawnSprite({
          sprite: 'ship_harpoon',
          x: hero.x + 0.6,
          y: hero.centerY + 0.2,
          endX: primary.x + 0.2,
          endY: primary.centerY,
          arcLift: 0.35,
          duration: 0.28,
          startScaleX: 2.1 * inten,
          endScaleX: 2.55 * inten,
          startRot: flightAngle,
          endRot: flightAngle - 0.06,
          easeKind: 1,
          renderOrder: 9.1,
        });
        this.spawnSprite({
          sprite: 'impact_starburst',
          x: primary.x,
          y: primary.centerY,
          delay: 0.22,
          duration: 0.36,
          startScaleX: 0.9,
          endScaleX: 3.1 * inten,
          tintHex: '#93e7ff',
          easeKind: 2,
          renderOrder: 9.2,
        });
        this.spawnSprite({
          sprite: 'shockwave_ring',
          x: primary.x,
          y: primary.centerY,
          delay: 0.22,
          duration: 0.42,
          startScaleX: 0.6,
          endScaleX: 3.4 * inten,
          tintHex: '#38bdf8',
          renderOrder: 8.8,
        });
        this.spawnSprite({
          sprite: 'brine_spray',
          x: primary.x,
          y: primary.centerY,
          endX: primary.x + 1.15,
          endY: primary.centerY + 0.4,
          delay: 0.23,
          duration: 0.44,
          startScaleX: 1.4,
          endScaleX: 2.5 * inten,
          renderOrder: 8.9,
        });
        break;
      }

      case 'skill_vague_iroise': {
        this.spawnSprite({
          sprite: 'speed_lines',
          x: stage.x,
          y: stage.y,
          duration: 0.44,
          startScaleX: 7.5,
          endScaleX: 11.5,
          tintHex: '#93e7ff',
          maxOpacity: 0.55,
          renderOrder: 8.0,
        });
        for (let i = 0; i < 3; i++) {
          const delay = i * 0.08;
          this.spawnSprite({
            sprite: 'sea_wave_crest',
            x: hero.x + 0.4 + i * 0.5,
            y: hero.y + 1.05 + (i % 2) * 0.28,
            endX: primary.x + 1.35 + (i - 1) * 0.75,
            endY: primary.y + 1.25 + (i % 2) * 0.2,
            delay,
            duration: 0.62,
            startScaleX: 2.4 * inten,
            startScaleY: 2.0 * inten,
            endScaleX: 3.9 * inten,
            endScaleY: 3.1 * inten,
            renderOrder: 8.7 + i * 0.1,
          });
          this.spawnSprite({
            sprite: 'brine_spray',
            x: stage.x - 0.5 + i * 1.1,
            y: primary.centerY - 0.2,
            endX: stage.x + 1.4 + i * 1.1,
            endY: primary.centerY + 0.9,
            delay: delay + 0.08,
            duration: 0.52,
            startScaleX: 1.5,
            endScaleX: 2.8 * inten,
            renderOrder: 9.0,
          });
        }
        // Purifying cleansing ring around Hero
        this.spawnSprite({
          sprite: 'runic_seal',
          x: hero.x,
          y: hero.y + 0.15,
          duration: 0.72,
          startScaleX: 1.6,
          startScaleY: 0.68,
          endScaleX: 3.2,
          endScaleY: 1.32,
          tintHex: '#93e7ff',
          renderOrder: 3.8,
        });
        break;
      }

      // ---- BARDE-TISSEUR SKILLS ----
      case 'skill_gwerz_dissonance': {
        for (let i = 0; i < targets.length; i++) {
          const t = targets[i];
          const delay = i * 0.06;
          this.spawnSprite({
            sprite: 'bell_wave',
            x: t.x,
            y: t.centerY + 0.15,
            delay,
            duration: 0.6,
            startScaleX: 1.1 * inten,
            endScaleX: 3.4 * inten,
            startRot: -0.15,
            endRot: 0.15,
            renderOrder: 8.8,
          });
          this.spawnSprite({
            sprite: 'wind_gust',
            x: t.x,
            y: t.centerY,
            delay: delay + 0.05,
            duration: 0.52,
            startScaleX: 1.0,
            endScaleX: 2.7 * inten,
            startRot: 0,
            endRot: 3.4,
            tintHex: '#d8ebff',
            renderOrder: 8.5,
          });
          this.spawnSprite({
            sprite: 'storm_lightning',
            x: t.x,
            y: t.centerY + 0.5,
            delay: delay + 0.08,
            duration: 0.34,
            startScaleX: 1.1,
            startScaleY: 2.2 * inten,
            endScaleX: 1.45,
            endScaleY: 2.5 * inten,
            renderOrder: 8.9,
          });
        }
        break;
      }

      case 'skill_chant_apaisement': {
        this.spawnSprite({
          sprite: 'fanal_flare',
          x: hero.x,
          y: hero.centerY + 0.65,
          duration: 0.72,
          startScaleX: 1.0,
          endScaleX: 3.1 * inten,
          startRot: 0,
          endRot: 0.75,
          renderOrder: 8.9,
        });
        this.spawnSprite({
          sprite: 'hearth_flame',
          x: hero.x,
          y: hero.y + 1.35,
          endY: hero.y + 1.75,
          duration: 0.68,
          startScaleX: 1.6,
          startScaleY: 1.4,
          endScaleX: 2.2 * inten,
          endScaleY: 2.7 * inten,
          maxOpacity: 0.78,
          renderOrder: 8.4,
        });
        this.spawnSprite({
          sprite: 'runic_seal',
          x: hero.x,
          y: hero.y + 0.14,
          duration: 0.85,
          startScaleX: 1.6,
          startScaleY: 0.68,
          endScaleX: 3.4 * inten,
          endScaleY: 1.4 * inten,
          tintHex: '#ffd166',
          renderOrder: 3.8,
        });
        this.spawnSprite({
          sprite: 'ember_burst',
          x: hero.x,
          y: hero.centerY,
          endY: hero.centerY + 0.9,
          delay: 0.08,
          duration: 0.62,
          startScaleX: 1.1,
          endScaleX: 2.5 * inten,
          renderOrder: 8.7,
        });
        break;
      }

      case 'skill_requiem_ys': {
        this.spawnSprite({
          sprite: 'speed_lines',
          x: primary.x,
          y: primary.centerY,
          duration: 0.45,
          startScaleX: 6.5,
          endScaleX: 11.0,
          tintHex: '#f4c462',
          maxOpacity: 0.58,
          renderOrder: 8.0,
        });
        this.spawnSprite({
          sprite: 'runic_seal',
          x: primary.x,
          y: primary.y + 0.16,
          duration: 0.92,
          startScaleX: 1.8,
          startScaleY: 0.74,
          endScaleX: 4.1 * inten,
          endScaleY: 1.68 * inten,
          tintHex: '#4cf2df',
          renderOrder: 3.8,
        });
        for (let b = 0; b < 3; b++) {
          const delay = b * 0.12;
          this.spawnSprite({
            sprite: 'bell_wave',
            x: primary.x,
            y: primary.centerY + 0.25,
            delay,
            duration: 0.46,
            startScaleX: 1.2 + b * 0.35,
            endScaleX: (3.2 + b * 0.7) * inten,
            renderOrder: 8.8 + b * 0.05,
          });
          this.spawnSprite({
            sprite: 'storm_lightning',
            x: primary.x + (b - 1) * 0.55,
            y: primary.centerY + 0.85,
            delay: delay + 0.03,
            duration: 0.3,
            startScaleX: 1.15,
            startScaleY: 2.8 * inten,
            endScaleX: 1.6,
            endScaleY: 3.1 * inten,
            renderOrder: 9.0,
          });
        }
        this.spawnSprite({
          sprite: 'ono_boum',
          x: primary.x,
          y: primary.centerY + 1.35,
          endY: primary.centerY + 1.75,
          delay: 0.18,
          duration: 0.62,
          startScaleX: 1.5 * inten,
          startScaleY: 0.75 * inten,
          endScaleX: 3.0 * inten,
          endScaleY: 1.5 * inten,
          easeKind: 2,
          renderOrder: 9.5,
        });
        break;
      }

      // ---- OMBRIER DU YEUN SKILLS ----
      case 'skill_marque_annwn': {
        this.spawnSprite({
          sprite: 'runic_seal',
          x: primary.x,
          y: primary.centerY + 0.1,
          duration: 0.74,
          startScaleX: 2.9 * inten,
          endScaleX: 1.85 * inten,
          startRot: 0,
          endRot: 1.4,
          tintHex: '#5ef7be',
          renderOrder: 8.9,
        });
        this.spawnSprite({
          sprite: 'spectral_wisp',
          x: primary.x,
          y: primary.centerY + 0.2,
          endY: primary.centerY + 0.65,
          delay: 0.06,
          duration: 0.64,
          startScaleX: 1.2,
          endScaleX: 2.25 * inten,
          renderOrder: 9.0,
        });
        this.spawnSprite({
          sprite: 'slash_standard',
          x: primary.x - 0.1,
          y: primary.centerY,
          duration: 0.3,
          startScaleX: 1.8,
          endScaleX: 2.9 * inten,
          startRot: 0.5,
          endRot: -0.7,
          tintHex: '#7c5cff',
          renderOrder: 8.8,
        });
        break;
      }

      case 'skill_etreinte_ronces': {
        for (let i = 0; i < targets.length; i++) {
          const t = targets[i];
          const delay = i * 0.06;
          this.spawnSprite({
            sprite: 'runic_seal',
            x: t.x,
            y: t.y + 0.14,
            delay,
            duration: 0.8,
            startScaleX: 1.5,
            startScaleY: 0.62,
            endScaleX: 3.1 * inten,
            endScaleY: 1.3 * inten,
            tintHex: '#7c5cff',
            renderOrder: 3.8,
          });
          this.spawnSprite({
            sprite: 'shadow_briars',
            x: t.x,
            y: t.y + 0.55,
            endY: t.y + 1.55,
            delay: delay + 0.04,
            duration: 0.72,
            startScaleX: 1.65 * inten,
            startScaleY: 0.7,
            endScaleX: 2.45 * inten,
            endScaleY: 3.05 * inten,
            easeKind: 2,
            renderOrder: 8.8,
          });
          this.spawnSprite({
            sprite: 'spectral_wisp',
            x: t.x + (i % 2 === 0 ? 0.35 : -0.35),
            y: t.centerY,
            endY: t.centerY + 1.1,
            delay: delay + 0.08,
            duration: 0.58,
            startScaleX: 1.0,
            endScaleX: 1.85 * inten,
            renderOrder: 8.9,
          });
        }
        break;
      }

      case 'skill_moisson_seuil': {
        this.spawnSprite({
          sprite: 'slash_flurry',
          x: primary.x,
          y: primary.centerY,
          duration: 0.36,
          startScaleX: 2.2 * inten,
          endScaleX: 3.7 * inten,
          startRot: 0.5,
          endRot: -0.9,
          tintHex: '#5ef7be',
          renderOrder: 9.0,
        });
        this.spawnSprite({
          sprite: 'shadow_briars',
          x: primary.x,
          y: primary.y + 1.2,
          duration: 0.62,
          startScaleX: 2.1 * inten,
          startScaleY: 2.5 * inten,
          endScaleX: 2.6 * inten,
          endScaleY: 2.9 * inten,
          renderOrder: 8.6,
        });
        // Siphoning spectral orbs streaming back from target to Hero (life drain visual!)
        for (let k = 0; k < 3; k++) {
          this.spawnSprite({
            sprite: 'spectral_wisp',
            x: primary.x,
            y: primary.centerY + (k - 1) * 0.35,
            endX: hero.x,
            endY: hero.centerY + 0.15,
            arcLift: 0.85 + k * 0.38,
            delay: 0.08 + k * 0.07,
            duration: 0.54,
            startScaleX: 1.15,
            endScaleX: 0.72,
            renderOrder: 9.1,
          });
        }
        this.spawnSprite({
          sprite: 'ono_zing',
          x: primary.x,
          y: primary.centerY + 1.25,
          endY: primary.centerY + 1.65,
          delay: 0.06,
          duration: 0.55,
          startScaleX: 1.4 * inten,
          startScaleY: 0.7 * inten,
          endScaleX: 2.75 * inten,
          endScaleY: 1.38 * inten,
          tintHex: '#5ef7be',
          easeKind: 2,
          renderOrder: 9.5,
        });
        break;
      }

      // ---- 4 ELEMENTAL REACTIONS ----
      case 'reaction_fracassement': {
        this.spawnSprite({
          sprite: 'seismic_crack',
          x: primary.x,
          y: primary.y + 0.2,
          duration: 0.85,
          startScaleX: 1.8,
          startScaleY: 0.78,
          endScaleX: 4.5 * inten,
          endScaleY: 1.9 * inten,
          renderOrder: 3.8,
        });
        this.spawnSprite({
          sprite: 'shockwave_ring',
          x: primary.x,
          y: primary.centerY,
          duration: 0.52,
          startScaleX: 1.0,
          endScaleX: 5.4 * inten,
          tintHex: '#f1d08a',
          renderOrder: 8.9,
        });
        this.spawnSprite({
          sprite: 'brine_spray',
          x: primary.x,
          y: primary.centerY,
          duration: 0.52,
          startScaleX: 1.4,
          endScaleX: 3.6 * inten,
          renderOrder: 8.8,
        });
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + 0.4;
          this.spawnSprite({
            sprite: 'granite_shard',
            x: primary.x,
            y: primary.centerY,
            endX: primary.x + Math.cos(ang) * 2.2,
            endY: primary.centerY + Math.sin(ang) * 1.4 + 0.8,
            duration: 0.62,
            startScaleX: 1.1,
            endScaleX: 0.45,
            startRot: ang,
            endRot: ang + 3.0,
            gravity: 6.5,
            vy: 2.5,
            renderOrder: 9.0,
          });
        }
        this.spawnSprite({
          sprite: 'ono_kraak',
          x: primary.x,
          y: primary.centerY + 1.35,
          endY: primary.centerY + 1.8,
          duration: 0.68,
          startScaleX: 1.6,
          startScaleY: 0.8,
          endScaleX: 3.2 * inten,
          endScaleY: 1.6 * inten,
          easeKind: 2,
          renderOrder: 9.5,
        });
        break;
      }

      case 'reaction_arc_iroise': {
        for (let i = 0; i < targets.length; i++) {
          const t = targets[i];
          const delay = i * 0.06;
          this.spawnSprite({
            sprite: 'storm_lightning',
            x: t.x,
            y: t.centerY + 0.75,
            delay,
            duration: 0.42,
            startScaleX: 1.45 * inten,
            startScaleY: 3.0 * inten,
            endScaleX: 1.9 * inten,
            endScaleY: 3.3 * inten,
            renderOrder: 9.1,
          });
          this.spawnSprite({
            sprite: 'impact_starburst',
            x: t.x,
            y: t.centerY,
            delay: delay + 0.03,
            duration: 0.38,
            startScaleX: 0.9,
            endScaleX: 2.8 * inten,
            tintHex: '#d8ebff',
            renderOrder: 9.0,
          });
        }
        // Horizontal chain-lightning arc bridging across enemy line
        if (targets.length >= 2) {
          this.spawnSprite({
            sprite: 'storm_lightning',
            x: targets[0].x,
            y: targets[0].centerY,
            endX: targets[targets.length - 1].x,
            endY: targets[targets.length - 1].centerY,
            delay: 0.05,
            duration: 0.38,
            startScaleX: 1.5,
            startScaleY: 2.8,
            endScaleX: 1.8,
            endScaleY: 3.2,
            startRot: Math.PI * 0.48,
            endRot: Math.PI * 0.52,
            renderOrder: 9.2,
          });
        }
        this.spawnSprite({
          sprite: 'ono_zing',
          x: primary.x,
          y: primary.centerY + 1.35,
          endY: primary.centerY + 1.8,
          duration: 0.65,
          startScaleX: 1.5,
          startScaleY: 0.75,
          endScaleX: 3.0 * inten,
          endScaleY: 1.5 * inten,
          tintHex: '#d8ebff',
          easeKind: 2,
          renderOrder: 9.5,
        });
        break;
      }

      case 'reaction_purification': {
        this.spawnSprite({
          sprite: 'hearth_flame',
          x: primary.x,
          y: primary.y + 1.45,
          endY: primary.y + 2.1,
          duration: 0.68,
          startScaleX: 1.8 * inten,
          startScaleY: 1.4 * inten,
          endScaleX: 2.9 * inten,
          endScaleY: 3.6 * inten,
          renderOrder: 8.9,
        });
        this.spawnSprite({
          sprite: 'fanal_flare',
          x: primary.x,
          y: primary.centerY + 0.3,
          delay: 0.05,
          duration: 0.58,
          startScaleX: 1.1,
          endScaleX: 4.1 * inten,
          startRot: 0,
          endRot: 0.8,
          renderOrder: 9.1,
        });
        this.spawnSprite({
          sprite: 'ember_burst',
          x: primary.x,
          y: primary.centerY,
          duration: 0.56,
          startScaleX: 1.2,
          endScaleX: 3.4 * inten,
          renderOrder: 9.0,
        });
        // Sacred light heal blessing returning to Hero
        this.spawnSprite({
          sprite: 'runic_seal',
          x: hero.x,
          y: hero.y + 0.16,
          delay: 0.1,
          duration: 0.72,
          startScaleX: 1.5,
          startScaleY: 0.65,
          endScaleX: 3.2,
          endScaleY: 1.35,
          tintHex: '#ffd166',
          renderOrder: 3.8,
        });
        this.spawnSprite({
          sprite: 'ono_boum',
          x: primary.x,
          y: primary.centerY + 1.4,
          endY: primary.centerY + 1.85,
          delay: 0.05,
          duration: 0.65,
          startScaleX: 1.5,
          startScaleY: 0.75,
          endScaleX: 3.1 * inten,
          endScaleY: 1.55 * inten,
          easeKind: 2,
          renderOrder: 9.5,
        });
        break;
      }

      case 'reaction_detonation_annwn': {
        this.spawnSprite({
          sprite: 'runic_seal',
          x: primary.x,
          y: primary.centerY,
          duration: 0.66,
          startScaleX: 0.9,
          endScaleX: 4.6 * inten,
          startRot: 0,
          endRot: -2.2,
          tintHex: '#7c5cff',
          renderOrder: 8.8,
        });
        this.spawnSprite({
          sprite: 'spectral_wisp',
          x: primary.x,
          y: primary.centerY,
          endY: primary.centerY + 0.85,
          duration: 0.62,
          startScaleX: 1.5,
          endScaleX: 3.4 * inten,
          renderOrder: 9.0,
        });
        this.spawnSprite({
          sprite: 'shockwave_ring',
          x: primary.x,
          y: primary.centerY,
          delay: 0.04,
          duration: 0.52,
          startScaleX: 0.8,
          endScaleX: 5.2 * inten,
          tintHex: '#4cf2df',
          renderOrder: 9.1,
        });
        this.spawnSprite({
          sprite: 'ono_boum',
          x: primary.x,
          y: primary.centerY + 1.35,
          endY: primary.centerY + 1.8,
          delay: 0.06,
          duration: 0.66,
          startScaleX: 1.5,
          startScaleY: 0.75,
          endScaleX: 3.1 * inten,
          endScaleY: 1.55 * inten,
          tintHex: '#c8b8ff',
          easeKind: 2,
          renderOrder: 9.5,
        });
        break;
      }

      // ---- BOSS ATTACKS ----
      case 'boss_glas_airain': {
        this.spawnSprite({
          sprite: 'bell_wave',
          x: primary.x,
          y: primary.centerY + 0.2,
          endX: hero.x + 0.6,
          endY: hero.centerY,
          duration: 0.64,
          startScaleX: 1.8 * inten,
          endScaleX: 4.8 * inten,
          renderOrder: 8.9,
        });
        this.spawnSprite({
          sprite: 'shockwave_ring',
          x: hero.x,
          y: hero.centerY,
          delay: 0.22,
          duration: 0.48,
          startScaleX: 0.8,
          endScaleX: 4.2 * inten,
          tintHex: '#f4c462',
          renderOrder: 9.0,
        });
        this.spawnSprite({
          sprite: 'ono_boum',
          x: stage.x,
          y: stage.y + 1.3,
          endY: stage.y + 1.7,
          delay: 0.14,
          duration: 0.62,
          startScaleX: 1.5,
          startScaleY: 0.75,
          endScaleX: 3.1 * inten,
          endScaleY: 1.55 * inten,
          easeKind: 2,
          renderOrder: 9.4,
        });
        break;
      }

      case 'boss_maree_abysses': {
        this.spawnSprite({
          sprite: 'sea_wave_crest',
          x: primary.x + 0.5,
          y: primary.y + 1.35,
          endX: hero.x - 0.4,
          endY: hero.y + 1.25,
          duration: 0.66,
          startScaleX: 2.6 * inten,
          startScaleY: 2.2 * inten,
          endScaleX: 4.4 * inten,
          endScaleY: 3.3 * inten,
          flipX: true,
          tintHex: '#6be5f5',
          renderOrder: 8.9,
        });
        this.spawnSprite({
          sprite: 'spectral_wisp',
          x: stage.x + 0.5,
          y: stage.y + 0.3,
          endX: hero.x,
          endY: hero.centerY + 0.5,
          delay: 0.1,
          duration: 0.58,
          startScaleX: 1.4,
          endScaleX: 2.6 * inten,
          renderOrder: 9.0,
        });
        this.spawnSprite({
          sprite: 'brine_spray',
          x: hero.x + 0.4,
          y: hero.centerY,
          endX: hero.x - 0.9,
          endY: hero.centerY + 0.65,
          delay: 0.24,
          duration: 0.46,
          startScaleX: 1.5,
          endScaleX: 2.9 * inten,
          flipX: true,
          renderOrder: 9.1,
        });
        break;
      }

      // ---- 4 SHIP ACTIONS (sea_battle) ----
      case 'ship_harpon_proue': {
        const bowX = hero.x + 1.25;
        const bowY = hero.y + 1.15;
        const dx = primary.x - bowX;
        const dy = primary.centerY - bowY;
        const angle = Math.atan2(dy, dx) - Math.PI * 0.25;
        this.spawnSprite({
          sprite: 'ship_harpoon',
          x: bowX,
          y: bowY,
          endX: primary.x + 0.25,
          endY: primary.centerY,
          arcLift: 0.42,
          duration: 0.30,
          startScaleX: 2.4 * inten,
          endScaleX: 2.9 * inten,
          startRot: angle,
          endRot: angle - 0.08,
          easeKind: 1,
          renderOrder: 9.1,
        });
        this.spawnSprite({
          sprite: 'impact_starburst',
          x: primary.x,
          y: primary.centerY,
          delay: 0.24,
          duration: 0.4,
          startScaleX: 1.1,
          endScaleX: 3.4 * inten,
          tintHex: '#f4c462',
          easeKind: 2,
          renderOrder: 9.2,
        });
        this.spawnSprite({
          sprite: 'ono_kraak',
          x: primary.x,
          y: primary.centerY + 1.3,
          endY: primary.centerY + 1.7,
          delay: 0.24,
          duration: 0.56,
          startScaleX: 1.4,
          startScaleY: 0.7,
          endScaleX: 2.8 * inten,
          endScaleY: 1.4 * inten,
          easeKind: 2,
          renderOrder: 9.5,
        });
        break;
      }

      case 'ship_fanal_antivoile': {
        this.spawnSprite({
          sprite: 'fanal_flare',
          x: hero.x + 1.1,
          y: hero.y + 2.05,
          duration: 0.84,
          startScaleX: 1.2,
          endScaleX: 4.8 * inten,
          startRot: 0,
          endRot: 1.1,
          renderOrder: 9.1,
        });
        this.spawnSprite({
          sprite: 'shockwave_ring',
          x: hero.x + 1.1,
          y: hero.y + 2.05,
          delay: 0.06,
          duration: 0.66,
          startScaleX: 1.0,
          endScaleX: 9.5 * inten,
          tintHex: '#ffd166',
          maxOpacity: 0.82,
          renderOrder: 8.8,
        });
        for (let i = 0; i < targets.length; i++) {
          const t = targets[i];
          this.spawnSprite({
            sprite: 'runic_seal',
            x: t.x,
            y: t.centerY + 0.1,
            delay: 0.18 + i * 0.06,
            duration: 0.62,
            startScaleX: 2.4,
            endScaleX: 1.5,
            startRot: 0,
            endRot: 1.5,
            tintHex: '#ffd166',
            renderOrder: 9.0,
          });
        }
        break;
      }

      case 'ship_manoeuvre_barre': {
        this.spawnSprite({
          sprite: 'sea_wave_crest',
          x: hero.x - 0.5,
          y: hero.y + 0.9,
          endX: hero.x + 1.8,
          endY: hero.y + 1.15,
          duration: 0.65,
          startScaleX: 2.2 * inten,
          startScaleY: 1.8 * inten,
          endScaleX: 3.4 * inten,
          endScaleY: 2.4 * inten,
          renderOrder: 8.7,
        });
        this.spawnSprite({
          sprite: 'wind_gust',
          x: hero.x + 0.2,
          y: hero.centerY,
          duration: 0.58,
          startScaleX: 1.4,
          endScaleX: 3.5 * inten,
          startRot: 0,
          endRot: 3.6,
          tintHex: '#93e7ff',
          renderOrder: 8.9,
        });
        this.spawnSprite({
          sprite: 'aegis_ward',
          x: hero.x + 0.3,
          y: hero.centerY + 0.1,
          delay: 0.08,
          duration: 0.62,
          startScaleX: 1.0,
          endScaleX: 2.35 * inten,
          tintHex: '#93e7ff',
          renderOrder: 9.0,
        });
        break;
      }

      case 'ship_joute_pont': {
        this.spawnSprite({
          sprite: 'bell_wave',
          x: hero.x + 0.85,
          y: hero.centerY + 0.45,
          endX: stage.x + 0.6,
          endY: stage.y + 0.35,
          duration: 0.62,
          startScaleX: 1.2,
          endScaleX: 3.8 * inten,
          renderOrder: 8.9,
        });
        this.spawnSprite({
          sprite: 'impact_starburst',
          x: stage.x,
          y: stage.y + 0.4,
          delay: 0.12,
          duration: 0.48,
          startScaleX: 0.9,
          endScaleX: 3.1 * inten,
          tintHex: '#f4c462',
          easeKind: 2,
          renderOrder: 9.0,
        });
        break;
      }

      // ---- PARRY COUNTER, CYAN INTERRUPT & POSTURE SHIFT ----
      case 'counter_parry_burst': {
        const px = hero.x + 0.78;
        const py = hero.centerY + 0.15;
        this.spawnSprite({
          sprite: 'parry_spark',
          x: px,
          y: py,
          duration: 0.38,
          startScaleX: 1.1 * inten,
          endScaleX: 3.4 * inten,
          startRot: -0.25,
          endRot: 0.45,
          easeKind: 2,
          renderOrder: 9.2,
        });
        this.spawnSprite({
          sprite: 'shockwave_ring',
          x: px,
          y: py,
          duration: 0.38,
          startScaleX: 0.7,
          endScaleX: 3.6 * inten,
          tintHex: '#f4c462',
          renderOrder: 8.9,
        });
        this.spawnSprite({
          sprite: 'ono_zing',
          x: px + 0.35,
          y: py + 1.05,
          endY: py + 1.45,
          duration: 0.52,
          startScaleX: 1.25 * inten,
          startScaleY: 0.62 * inten,
          endScaleX: 2.55 * inten,
          endScaleY: 1.28 * inten,
          easeKind: 2,
          renderOrder: 9.5,
        });
        break;
      }

      case 'interrupt_cyan_shatter': {
        this.spawnSprite({
          sprite: 'telegraph_hex',
          x: primary.x,
          y: primary.centerY,
          duration: 0.42,
          startScaleX: 2.3 * inten,
          endScaleX: 4.5 * inten,
          startRot: 0,
          endRot: 1.4,
          tintHex: '#4cf2df',
          renderOrder: 9.0,
        });
        this.spawnSprite({
          sprite: 'impact_starburst',
          x: primary.x,
          y: primary.centerY,
          duration: 0.4,
          startScaleX: 1.0,
          endScaleX: 3.5 * inten,
          tintHex: '#4cf2df',
          easeKind: 2,
          renderOrder: 9.1,
        });
        this.spawnSprite({
          sprite: 'storm_lightning',
          x: primary.x,
          y: primary.centerY + 0.3,
          duration: 0.34,
          startScaleX: 1.3,
          startScaleY: 2.6 * inten,
          endScaleX: 1.8,
          endScaleY: 3.0 * inten,
          tintHex: '#4cf2df',
          renderOrder: 9.2,
        });
        this.spawnSprite({
          sprite: 'ono_bris',
          x: primary.x,
          y: primary.centerY + 1.3,
          endY: primary.centerY + 1.75,
          duration: 0.62,
          startScaleX: 1.45 * inten,
          startScaleY: 0.72 * inten,
          endScaleX: 2.95 * inten,
          endScaleY: 1.48 * inten,
          easeKind: 2,
          renderOrder: 9.5,
        });
        break;
      }

      case 'posture_shift': {
        this.spawnSprite({
          sprite: 'runic_seal',
          x: hero.x,
          y: hero.y + 0.14,
          duration: 0.68,
          startScaleX: 1.5,
          startScaleY: 0.62,
          endScaleX: 3.6 * inten,
          endScaleY: 1.48 * inten,
          startRot: 0,
          endRot: 1.1,
          tintHex: tint,
          renderOrder: 3.8,
        });
        this.spawnSprite({
          sprite: 'wind_gust',
          x: hero.x,
          y: hero.centerY - 0.15,
          endY: hero.centerY + 0.55,
          duration: 0.52,
          startScaleX: 1.3,
          endScaleX: 2.8 * inten,
          startRot: 0,
          endRot: 3.2,
          tintHex: tint,
          renderOrder: 8.8,
        });
        this.spawnSprite({
          sprite: 'parry_spark',
          x: hero.x,
          y: hero.centerY + 0.35,
          duration: 0.4,
          startScaleX: 0.85,
          endScaleX: 2.3 * inten,
          tintHex: tint,
          renderOrder: 9.0,
        });
        break;
      }
    }
  }

  /**
   * Drains all newly queued VFX events from `runtimeState.battle.vfxQueue`
   * and advances every active pooled particle without per-frame allocations.
   */
  public update(dt: number, anchors: CombatVfxStageAnchors): void {
    const queue = runtimeState.battle.vfxQueue;
    if (queue.length > 0) {
      for (let i = 0; i < queue.length; i++) {
        const ev = queue[i];
        if (ev.id > this.lastDrainedId) {
          this.lastDrainedId = ev.id;
          this.triggerEvent(ev, anchors);
        }
      }
      queue.length = 0;
    }

    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (!p.active) continue;

      if (p.delay > 0) {
        p.delay -= dt;
        if (p.delay > 0) continue;
        p.mesh.visible = true;
      }

      p.age += dt;
      if (p.age >= p.duration) {
        p.active = false;
        p.mesh.visible = false;
        p.mat.uniforms.uOpacity.value = 0;
        continue;
      }

      const rawT = p.age / p.duration;
      const moveT = p.easeKind === 1 ? rawT : easeOutCubic(rawT);
      const scaleT = p.easeKind === 2 ? easeOutBack(Math.min(1, rawT * 1.45)) : moveT;

      let px = p.startX + (p.endX - p.startX) * moveT;
      let py = p.startY + (p.endY - p.startY) * moveT + Math.sin(rawT * Math.PI) * p.arcLift;
      if (p.gravity !== 0) {
        py = p.startY + p.vy * p.age - 0.5 * p.gravity * p.age * p.age;
        px = p.startX + (p.endX - p.startX) * rawT;
      }

      const sx = p.startScaleX + (p.endScaleX - p.startScaleX) * scaleT;
      const sy = p.startScaleY + (p.endScaleY - p.startScaleY) * scaleT;
      const rot = p.startRot + (p.endRot - p.startRot) * moveT;

      let opacity = p.maxOpacity;
      if (p.fadeInFrac > 0 && rawT < p.fadeInFrac) {
        opacity *= rawT / p.fadeInFrac;
      } else if (p.fadeOutFrac > 0 && rawT > 1 - p.fadeOutFrac) {
        opacity *= Math.max(0, (1 - rawT) / p.fadeOutFrac);
      }

      p.mesh.position.set(px, py, p.z);
      p.mesh.rotation.z = rot;
      p.mesh.scale.set(Math.max(0.01, sx), Math.max(0.01, sy), 1);
      p.mat.uniforms.uOpacity.value = opacity;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.clearAll();
    this.sharedGeom.dispose();
    this.fallbackTex.dispose();
    for (let i = 0; i < this.pool.length; i++) {
      this.pool[i].mat.dispose();
    }
    this.group.clear();
  }
}
