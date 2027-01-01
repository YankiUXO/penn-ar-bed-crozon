import * as THREE from 'three';
import type { ClassId } from '../../config/classes';
import type { PlateId, ZoneId } from '../../config/worldContract';
import { useGameStore } from '../../state/gameStore';

// ============================================================================
// PENN-AR-BED V2 — ASYNC WEBP ASSET CACHE (<= 128 MB LRU VRAM BUDGET)
//
// UV CONVENTION (SINGLE SOURCE OF TRUTH ACROSS ENTIRE V2 RENDERER):
//   All JSON manifests (`tiles_meta.json`, `props_atlas.json`, `manifest.json`,
//   `scene.json`) declare `"uvOrigin": "top-left"` with rects `[u, v, w, h]`.
//   Every WebP texture loaded through this cache uses `texture.flipY = false`
//   with `createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })`.
//   Therefore:
//     - Image row 0 (top edge) lives at UV `v = 0.0`.
//     - Image row H-1 (bottom edge) lives at UV `v = 1.0`.
//     - Shaders & custom geometries sample raw top-left `[u, v, w, h]` directly
//       (for a standard quad with `localUv.y = 1` at top, sample `v + (1.0 - localUv.y) * h`).
// ============================================================================

export type TextureColorKind = 'srgb' | 'linear';

export interface LoadTextureOptions {
  colorKind?: TextureColorKind;
  anisotropy?: number;
  wrapS?: THREE.Wrapping;
  wrapT?: THREE.Wrapping;
  minFilter?: THREE.MinificationTextureFilter;
  magFilter?: THREE.MagnificationTextureFilter;
  generateMipmaps?: boolean;
  pin?: boolean;
}

interface TextureCacheEntry {
  key: string;
  relPath: string;
  texture: THREE.Texture;
  bitmap: ImageBitmap | null;
  width: number;
  height: number;
  bytes: number;
  lastUsed: number;
  pinned: boolean;
}

export interface AssetCacheStats {
  bytes: number;
  maxBytes: number;
  count: number;
  hits: number;
  misses: number;
}

export const VRAM_BUDGET_BYTES = 128 * 1024 * 1024; // 128 MB estimated RGBA cap

export const ALL_HERO_CLASS_IDS: ReadonlyArray<ClassId> = [
  'garde-menhir',
  'passeur-ecume',
  'barde-tisseur',
  'ombrier-yeun',
];

export const CROZON_PLATES: ReadonlyArray<PlateId> = [
  'yann_tavern',
  'cove_boat',
  'cliff_menhir',
  'ritual_menhir',
  'dolmen_combat',
  'sea_battle',
];

export const PEN_HIR_PLATES: ReadonlyArray<PlateId> = [
  'pen_hir_cliffs',
  'pen_hir_combat',
  'sea_battle',
];

export const CROZON_ENEMIES: ReadonlyArray<string> = [
  'garde_cairn',
  'hurleur_voile',
  'lame_brume',
  'boss_sonneur_ys',
];

export const PEN_HIR_ENEMIES: ReadonlyArray<string> = [
  'garde_cairn',
  'hurleur_voile',
  'lame_brume',
];

export const PEN_HIR_NPCS: ReadonlyArray<string> = ['malo', 'nolwenn'];

export const VERTICAL_SLICE_PLATES: ReadonlyArray<PlateId> = CROZON_PLATES;

export const VERTICAL_SLICE_CHARACTERS: ReadonlyArray<string> = [
  'garde-menhir',
  'passeur-ecume',
  ...CROZON_ENEMIES,
];

export function resolveAssetUrl(relPath: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const cleanRel = relPath.replace(/^\/+/, '');
  return `${normalizedBase}${cleanRel}`;
}

function makeTextureKey(relPath: string, colorKind: TextureColorKind, mipmaps: boolean): string {
  return `${relPath}|${colorKind}|${mipmaps ? 'm1' : 'm0'}`;
}

function estimateTextureBytes(width: number, height: number, hasMipmaps: boolean): number {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  return Math.ceil(w * h * 4 * (hasMipmaps ? 1.334 : 1.0));
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

function disposeEntry(entry: TextureCacheEntry): void {
  entry.texture.dispose();
  if (entry.bitmap && typeof entry.bitmap.close === 'function') {
    try {
      entry.bitmap.close();
    } catch {
      // Bitmap may already be closed
    }
  }
  entry.bitmap = null;
}

export class AssetCache {
  private readonly maxBytes: number;
  private textures = new Map<string, TextureCacheEntry>();
  private inflightTextures = new Map<string, Promise<THREE.Texture>>();
  private jsonCache = new Map<string, unknown>();
  private inflightJson = new Map<string, Promise<unknown>>();
  private totalBytes = 0;
  private useTick = 0;
  private hits = 0;
  private misses = 0;
  private idleHandle: number | null = null;
  private prefetchGeneration = 0;
  private disposed = false;

  constructor(maxBytes = VRAM_BUDGET_BYTES) {
    this.maxBytes = maxBytes;
  }

  public getStats(): AssetCacheStats {
    return {
      bytes: this.totalBytes,
      maxBytes: this.maxBytes,
      count: this.textures.size,
      hits: this.hits,
      misses: this.misses,
    };
  }

  public getCachedTexture(
    relPath: string,
    colorKind: TextureColorKind = 'srgb',
    generateMipmaps = true
  ): THREE.Texture | null {
    const key = makeTextureKey(relPath, colorKind, generateMipmaps);
    const entry = this.textures.get(key);
    if (!entry) return null;
    entry.lastUsed = ++this.useTick;
    return entry.texture;
  }

  public async loadTexture(
    relPath: string,
    options: LoadTextureOptions = {}
  ): Promise<THREE.Texture> {
    const colorKind: TextureColorKind = options.colorKind ?? 'srgb';
    const generateMipmaps = options.generateMipmaps ?? true;
    const key = makeTextureKey(relPath, colorKind, generateMipmaps);

    const existing = this.textures.get(key);
    if (existing) {
      this.hits += 1;
      existing.lastUsed = ++this.useTick;
      if (options.pin) existing.pinned = true;
      return existing.texture;
    }

    const inflight = this.inflightTextures.get(key);
    if (inflight) {
      this.hits += 1;
      return inflight;
    }

    this.misses += 1;
    const url = resolveAssetUrl(relPath);

    const promise = (async (): Promise<THREE.Texture> => {
      let bitmap: ImageBitmap | null = null;
      let width = 1;
      let height = 1;
      let texture: THREE.Texture;

      if (typeof createImageBitmap === 'function' && typeof fetch === 'function') {
        try {
          const res = await fetch(url);
          if (!res.ok) {
            throw new Error(`HTTP ${res.status} for ${url}`);
          }
          const blob = await res.blob();
          bitmap = await createImageBitmap(blob, {
            premultiplyAlpha: 'none',
            colorSpaceConversion: 'none',
          });
          width = bitmap.width;
          height = bitmap.height;
          texture = new THREE.Texture(bitmap);
        } catch {
          const img = await loadImageElement(url);
          width = img.naturalWidth || img.width || 1;
          height = img.naturalHeight || img.height || 1;
          texture = new THREE.Texture(img);
        }
      } else {
        const img = await loadImageElement(url);
        width = img.naturalWidth || img.width || 1;
        height = img.naturalHeight || img.height || 1;
        texture = new THREE.Texture(img);
      }

      // Single-convention top-left UV contract across the entire V2 pipeline
      texture.flipY = false;
      texture.colorSpace =
        colorKind === 'linear' ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      texture.wrapS = options.wrapS ?? THREE.ClampToEdgeWrapping;
      texture.wrapT = options.wrapT ?? THREE.ClampToEdgeWrapping;
      texture.generateMipmaps = generateMipmaps;
      texture.minFilter =
        options.minFilter ??
        (generateMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter);
      texture.magFilter = options.magFilter ?? THREE.LinearFilter;
      if (options.anisotropy !== undefined) {
        texture.anisotropy = options.anisotropy;
      }
      texture.name = relPath;
      texture.needsUpdate = true;

      if (this.disposed) {
        texture.dispose();
        if (bitmap && typeof bitmap.close === 'function') bitmap.close();
        return texture;
      }

      const bytes = estimateTextureBytes(width, height, generateMipmaps);
      const entry: TextureCacheEntry = {
        key,
        relPath,
        texture,
        bitmap,
        width,
        height,
        bytes,
        lastUsed: ++this.useTick,
        pinned: Boolean(options.pin),
      };

      this.textures.set(key, entry);
      this.totalBytes += bytes;
      this.evictIfNeeded();
      return texture;
    })();

    this.inflightTextures.set(key, promise);
    try {
      return await promise;
    } finally {
      this.inflightTextures.delete(key);
    }
  }

  public async loadJson<T>(relPath: string): Promise<T> {
    if (this.jsonCache.has(relPath)) {
      return this.jsonCache.get(relPath) as T;
    }
    const inflight = this.inflightJson.get(relPath);
    if (inflight) {
      return inflight as Promise<T>;
    }

    const url = resolveAssetUrl(relPath);
    const promise = (async () => {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading JSON ${url}`);
      }
      const data = (await res.json()) as T;
      if (!this.disposed) {
        this.jsonCache.set(relPath, data);
      }
      return data;
    })();

    this.inflightJson.set(relPath, promise);
    try {
      return await promise;
    } finally {
      this.inflightJson.delete(relPath);
    }
  }

  public pinTexture(
    relPath: string,
    pinned: boolean,
    colorKind: TextureColorKind = 'srgb',
    generateMipmaps = true
  ): void {
    const key = makeTextureKey(relPath, colorKind, generateMipmaps);
    const entry = this.textures.get(key);
    if (entry) entry.pinned = pinned;
  }

  public prefetchZoneAssets(
    zoneId: ZoneId,
    plateIds?: ReadonlyArray<PlateId>,
    characterIds?: ReadonlyArray<string>,
    npcIds?: ReadonlyArray<string>
  ): void {
    if (typeof window === 'undefined' || this.disposed) return;

    // Cancel any previous zone prefetch queue before starting the new zone
    this.cancelPrefetch();
    const gen = this.prefetchGeneration;
    const activeHeroClass = useGameStore.getState().classId;

    const resolvedPlates: ReadonlyArray<PlateId> =
      plateIds ??
      (zoneId === 'crozon_rade'
        ? CROZON_PLATES
        : zoneId === 'pen_hir'
          ? PEN_HIR_PLATES
          : ['sea_battle']);

    const resolvedCharacters: ReadonlyArray<string> =
      characterIds ??
      (zoneId === 'crozon_rade'
        ? [activeHeroClass, ...CROZON_ENEMIES]
        : zoneId === 'pen_hir'
          ? [activeHeroClass, ...PEN_HIR_ENEMIES]
          : [activeHeroClass]);

    const resolvedNpcs: ReadonlyArray<string> =
      npcIds ?? (zoneId === 'pen_hir' ? PEN_HIR_NPCS : []);

    const uniquePlates = Array.from(new Set(resolvedPlates));
    const uniqueChars = Array.from(new Set(resolvedCharacters));
    const uniqueNpcs = Array.from(new Set(resolvedNpcs));

    const queue: Array<() => Promise<unknown>> = [];
    // Living-world shared atlases & directional sprite sheets (hits cache instantaneously if already pinned)
    queue.push(() => this.loadJson('biomes/crozon_coast/props_ext_atlas.json').catch(() => null));
    queue.push(() =>
      this.loadTexture('biomes/crozon_coast/props_ext_atlas.webp', {
        colorKind: 'srgb',
        anisotropy: 4,
        generateMipmaps: true,
      }).catch(() => null)
    );
    queue.push(() =>
      this.loadTexture('biomes/crozon_coast/props_ext_normal.webp', {
        colorKind: 'linear',
        anisotropy: 4,
        generateMipmaps: true,
      }).catch(() => null)
    );
    queue.push(() =>
      this.loadTexture('biomes/crozon_coast/fx_anim_sheet.webp', {
        colorKind: 'srgb',
        generateMipmaps: true,
      }).catch(() => null)
    );
    queue.push(() =>
      this.loadJson('biomes/crozon_coast/buildings_trim_meta.json').catch(() => null)
    );
    queue.push(() =>
      this.loadTexture('biomes/crozon_coast/buildings_bd_albedo.webp', {
        colorKind: 'srgb',
        anisotropy: 4,
        generateMipmaps: true,
      }).catch(() => null)
    );
    queue.push(() =>
      this.loadTexture('biomes/crozon_coast/buildings_bd_normal.webp', {
        colorKind: 'linear',
        anisotropy: 4,
        generateMipmaps: true,
      }).catch(() => null)
    );
    queue.push(() =>
      this.loadTexture('biomes/crozon_coast/buildings_bd_emissive.webp', {
        colorKind: 'srgb',
        anisotropy: 4,
        generateMipmaps: true,
      }).catch(() => null)
    );
    queue.push(() =>
      this.loadTexture('biomes/crozon_coast/bd_markers_sheet.webp', {
        colorKind: 'srgb',
        anisotropy: 4,
        generateMipmaps: true,
      }).catch(() => null)
    );
    queue.push(() => this.loadJson('characters/boat/boat_parts_manifest.json').catch(() => null));
    queue.push(() =>
      this.loadTexture('characters/boat/boat_parts.webp', {
        colorKind: 'srgb',
        generateMipmaps: true,
      }).catch(() => null)
    );
    queue.push(() => this.loadJson('characters/boat/boat_manifest.json').catch(() => null));
    queue.push(() =>
      this.loadTexture('characters/boat/boat_sheet.webp', {
        colorKind: 'srgb',
        generateMipmaps: true,
      }).catch(() => null)
    );
    queue.push(() =>
      this.loadJson(`characters/${activeHeroClass}/overworld_manifest.json`).catch(() => null)
    );
    queue.push(() =>
      this.loadTexture(`characters/${activeHeroClass}/overworld_sheet.webp`, {
        colorKind: 'srgb',
        generateMipmaps: true,
      }).catch(() => null)
    );
    for (const pid of uniquePlates) {
      queue.push(() => this.loadJson(`scenes/${pid}/scene.json`).catch(() => null));
      queue.push(() =>
        this.loadTexture(`scenes/${pid}/base.webp`, {
          colorKind: 'srgb',
          generateMipmaps: false,
        }).catch(() => null)
      );
      queue.push(() =>
        this.loadTexture(`scenes/${pid}/fx_mask.webp`, {
          colorKind: 'linear',
          generateMipmaps: false,
        }).catch(() => null)
      );
    }
    for (const cid of uniqueChars) {
      queue.push(() => this.loadJson(`characters/${cid}/manifest.json`).catch(() => null));
      queue.push(() =>
        this.loadTexture(`characters/${cid}/combat_sheet.webp`, {
          colorKind: 'srgb',
          generateMipmaps: true,
        }).catch(() => null)
      );
    }
    for (const nid of uniqueNpcs) {
      queue.push(() =>
        this.loadTexture(`npcs/${nid}/portrait.webp`, {
          colorKind: 'srgb',
          generateMipmaps: false,
        }).catch(() => null)
      );
      queue.push(() =>
        this.loadTexture(`npcs/${nid}/token.webp`, {
          colorKind: 'srgb',
          generateMipmaps: true,
        }).catch(() => null)
      );
    }

    const scheduleNext = () => {
      if (this.disposed || gen !== this.prefetchGeneration || queue.length === 0) {
        if (gen === this.prefetchGeneration) this.idleHandle = null;
        return;
      }
      const runBatch = () => {
        if (this.disposed || gen !== this.prefetchGeneration) return;
        const task = queue.shift();
        if (!task) return;
        task().finally(() => {
          scheduleNext();
        });
      };

      const ric = (
        window as unknown as {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        }
      ).requestIdleCallback;
      if (typeof ric === 'function') {
        this.idleHandle = ric(runBatch, { timeout: 2200 });
      } else {
        this.idleHandle = window.setTimeout(runBatch, 180);
      }
    };

    scheduleNext();
  }

  public cancelPrefetch(): void {
    this.prefetchGeneration += 1;
    if (this.idleHandle === null || typeof window === 'undefined') return;
    const cic = (
      window as unknown as {
        cancelIdleCallback?: (id: number) => void;
      }
    ).cancelIdleCallback;
    if (typeof cic === 'function') {
      try {
        cic(this.idleHandle);
      } catch {
        window.clearTimeout(this.idleHandle);
      }
    } else {
      window.clearTimeout(this.idleHandle);
    }
    this.idleHandle = null;
  }

  private evictIfNeeded(): void {
    if (this.totalBytes <= this.maxBytes) return;

    const candidates: TextureCacheEntry[] = [];
    for (const entry of this.textures.values()) {
      if (!entry.pinned) candidates.push(entry);
    }
    candidates.sort((a, b) => a.lastUsed - b.lastUsed);

    for (let i = 0; i < candidates.length && this.totalBytes > this.maxBytes; i++) {
      const target = candidates[i];
      this.textures.delete(target.key);
      this.totalBytes -= target.bytes;
      disposeEntry(target);
    }
  }

  public releasePrefix(relPrefix: string): void {
    const toDelete: string[] = [];
    for (const [key, entry] of this.textures.entries()) {
      if (entry.relPath.startsWith(relPrefix)) {
        toDelete.push(key);
        this.totalBytes -= entry.bytes;
        disposeEntry(entry);
      }
    }
    for (const key of toDelete) {
      this.textures.delete(key);
    }
  }

  public disposeAll(): void {
    this.disposed = true;
    this.cancelPrefetch();
    for (const entry of this.textures.values()) {
      disposeEntry(entry);
    }
    this.textures.clear();
    this.inflightTextures.clear();
    this.jsonCache.clear();
    this.inflightJson.clear();
    this.totalBytes = 0;
  }

  /** Re-arms cache after hot-reload or context loss recovery. */
  public resetForRemount(): void {
    this.disposed = false;
  }
}

export const assetCache = new AssetCache();
