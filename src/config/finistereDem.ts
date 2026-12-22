import {
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  NoColorSpace,
  RGBAFormat,
  UnsignedByteType,
} from 'three';

// Shared Finistère 1,280 x 1,280m world coordinate contract (duplicated locally to avoid circular deps with crozonWorld.ts)
const DEM_WORLD_MIN_X = -560;
const DEM_WORLD_MIN_Z = -320;
const DEM_WORLD_SIZE_X = 1280;
const DEM_WORLD_SIZE_Z = 1280;

export const DEM_SIZE = 512;
export const DEM_MIN_Y = -20.0;
export const DEM_MAX_Y = 110.0;

const DEM_HEIGHT_SPAN = DEM_MAX_Y - DEM_MIN_Y;
const DEM_MAX_INDEX = DEM_SIZE - 1;
const INV_DEM_WORLD_SIZE_X = 1 / DEM_WORLD_SIZE_X;
const INV_DEM_WORLD_SIZE_Z = 1 / DEM_WORLD_SIZE_Z;
const INV_255 = 1 / 255;

export interface WorldMaskSample {
  /** Biome / highland scalar in [0, 1] (0 coastal/cliff, 0.5 heather/gorse landes, 1.0 pale-quartzite highland tors). */
  biome: number;
  /** Beaten trail / road mask in [0, 1]. */
  trail: number;
  /** Yeun Elez dark peat bog mask in [0, 1] (>= ~0.706 submerged, ~0.251..0.706 wet margins). */
  bog: number;
  /** Unpacked cliff slope weight in [0, 1] (decoded from alpha >= 128). */
  cliff: number;
}

let demHeights: Float32Array | null = null;
let maskBytes: Uint8Array<ArrayBuffer> | null = null;
let demLoaded = false;
let loadPromise: Promise<void> | null = null;
let cachedMaskTexture: DataTexture | null = null;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function getBaseUrl(): string {
  const env = (import.meta as { env?: { BASE_URL?: string } }).env;
  const raw = env?.BASE_URL ?? './';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

function createDefaultMaskBytes(): Uint8Array<ArrayBuffer> {
  const arr = new Uint8Array(new ArrayBuffer(DEM_SIZE * DEM_SIZE * 4));
  for (let i = 0; i < arr.length; i += 4) {
    arr[i] = 128; // heather/gorse landes
    arr[i + 1] = 0; // no trail
    arr[i + 2] = 0; // no bog
    arr[i + 3] = 128; // cliffWeight = 0 (alpha always >= 128)
  }
  return arr;
}

function decodeDemBinary(buffer: ArrayBuffer): Float32Array {
  const expectedBytes = DEM_SIZE * DEM_SIZE * 2;
  if (buffer.byteLength < expectedBytes) {
    throw new Error(
      `[finistereDem] Expected ${expectedBytes} bytes in finistere_dem.bin, got ${buffer.byteLength}`
    );
  }
  const view = new DataView(buffer);
  const heights = new Float32Array(DEM_SIZE * DEM_SIZE);
  const scale = DEM_HEIGHT_SPAN / 65535.0;
  for (let i = 0; i < heights.length; i++) {
    const raw = view.getUint16(i * 2, true);
    heights[i] = DEM_MIN_Y + raw * scale;
  }
  return heights;
}

function loadMasksPng(url: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = DEM_SIZE;
        canvas.height = DEM_SIZE;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          reject(new Error('[finistereDem] Could not acquire 2D canvas context for finistere_masks.png'));
          return;
        }
        ctx.drawImage(img, 0, 0, DEM_SIZE, DEM_SIZE);
        const imageData = ctx.getImageData(0, 0, DEM_SIZE, DEM_SIZE);
        // Copy out un-premultiplied RGBA bytes (alpha >= 128 guaranteed by baker)
        const copy = new Uint8Array(new ArrayBuffer(imageData.data.byteLength));
        copy.set(imageData.data);
        resolve(copy);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => {
      reject(new Error(`[finistereDem] Failed to load mask image at ${url}`));
    };
    img.src = url;
  });
}

function syncCachedMaskTexture(): void {
  if (!cachedMaskTexture || !maskBytes) return;
  cachedMaskTexture.image.data = maskBytes;
  cachedMaskTexture.needsUpdate = true;
}

/**
 * Loads baked Finistère 512x512 DEM heightfield & RGBA biome/trail/bog/cliff masks once.
 * Must be awaited before importing worldColliders.ts so static colliders sample real elevations.
 */
export function loadFinistereWorldData(): Promise<void> {
  if (loadPromise) return loadPromise;

  if (typeof window === 'undefined' || typeof fetch === 'undefined' || typeof Image === 'undefined') {
    loadPromise = Promise.resolve();
    return loadPromise;
  }

  const base = getBaseUrl();
  const demUrl = `${base}world/finistere_dem.bin`;
  const masksUrl = `${base}world/finistere_masks.png`;

  loadPromise = (async () => {
    const [demResult, masksResult] = await Promise.allSettled([
      fetch(demUrl).then((res) => {
        if (!res.ok) throw new Error(`[finistereDem] HTTP ${res.status} fetching ${demUrl}`);
        return res.arrayBuffer();
      }),
      loadMasksPng(masksUrl),
    ]);

    if (demResult.status === 'fulfilled') {
      demHeights = decodeDemBinary(demResult.value);
      demLoaded = true;
    } else {
      console.error('[finistereDem] Failed to load DEM heightfield:', demResult.reason);
    }

    if (masksResult.status === 'fulfilled') {
      maskBytes = masksResult.value;
      syncCachedMaskTexture();
    } else {
      console.error('[finistereDem] Failed to load world masks:', masksResult.reason);
      if (!maskBytes) {
        maskBytes = createDefaultMaskBytes();
      }
    }
  })();

  return loadPromise;
}

export function isDemLoaded(): boolean {
  return demLoaded && demHeights !== null;
}

/**
 * Synchronous bilinear height query over the 512x512 Finistère DEM (clamped to world bounds).
 * Returns 0 if the DEM has not been loaded yet.
 */
export function sampleDemHeight(x: number, z: number): number {
  const heights = demHeights;
  if (!heights) return 0;

  const u = clamp01((x - DEM_WORLD_MIN_X) * INV_DEM_WORLD_SIZE_X);
  const v = clamp01((z - DEM_WORLD_MIN_Z) * INV_DEM_WORLD_SIZE_Z);
  const gx = u * DEM_MAX_INDEX;
  const gz = v * DEM_MAX_INDEX;
  const x0 = gx | 0;
  const z0 = gz | 0;
  const x1 = x0 < DEM_MAX_INDEX ? x0 + 1 : x0;
  const z1 = z0 < DEM_MAX_INDEX ? z0 + 1 : z0;
  const fx = gx - x0;
  const fz = gz - z0;

  const row0 = z0 * DEM_SIZE;
  const row1 = z1 * DEM_SIZE;
  const h00 = heights[row0 + x0];
  const h10 = heights[row0 + x1];
  const h01 = heights[row1 + x0];
  const h11 = heights[row1 + x1];

  const h0 = h00 + (h10 - h00) * fx;
  const h1 = h01 + (h11 - h01) * fx;
  return h0 + (h1 - h0) * fz;
}

/**
 * Zero-allocation bilinear sample of the Finistère RGBA biome/trail/bog/cliff mask.
 * Writes directly into `out` and returns it.
 */
export function sampleWorldMasks(x: number, z: number, out: WorldMaskSample): WorldMaskSample {
  const bytes = maskBytes;
  if (!bytes) {
    out.biome = 0.5;
    out.trail = 0;
    out.bog = 0;
    out.cliff = 0;
    return out;
  }

  const u = clamp01((x - DEM_WORLD_MIN_X) * INV_DEM_WORLD_SIZE_X);
  const v = clamp01((z - DEM_WORLD_MIN_Z) * INV_DEM_WORLD_SIZE_Z);
  const gx = u * DEM_MAX_INDEX;
  const gz = v * DEM_MAX_INDEX;
  const x0 = gx | 0;
  const z0 = gz | 0;
  const x1 = x0 < DEM_MAX_INDEX ? x0 + 1 : x0;
  const z1 = z0 < DEM_MAX_INDEX ? z0 + 1 : z0;
  const fx = gx - x0;
  const fz = gz - z0;
  const oneMinusFx = 1 - fx;
  const oneMinusFz = 1 - fz;

  const w00 = oneMinusFx * oneMinusFz;
  const w10 = fx * oneMinusFz;
  const w01 = oneMinusFx * fz;
  const w11 = fx * fz;

  const row0 = z0 * DEM_SIZE;
  const row1 = z1 * DEM_SIZE;
  const i00 = (row0 + x0) * 4;
  const i10 = (row0 + x1) * 4;
  const i01 = (row1 + x0) * 4;
  const i11 = (row1 + x1) * 4;

  const r = bytes[i00] * w00 + bytes[i10] * w10 + bytes[i01] * w01 + bytes[i11] * w11;
  const g = bytes[i00 + 1] * w00 + bytes[i10 + 1] * w10 + bytes[i01 + 1] * w01 + bytes[i11 + 1] * w11;
  const b = bytes[i00 + 2] * w00 + bytes[i10 + 2] * w10 + bytes[i01 + 2] * w01 + bytes[i11 + 2] * w11;
  const a = bytes[i00 + 3] * w00 + bytes[i10 + 3] * w10 + bytes[i01 + 3] * w01 + bytes[i11 + 3] * w11;

  out.biome = r * INV_255;
  out.trail = g * INV_255;
  out.bog = b * INV_255;
  // Unpack alpha [128..255] -> [0..1] (matches GLSL clamp((a - 128/255) * (255/127), 0, 1))
  out.cliff = clamp01((a * INV_255 - 128 / 255) * (255 / 127));
  return out;
}

/**
 * Lazily instantiates a 512x512 RGBA DataTexture backed by the decoded mask buffer.
 * Physics modules never call this, so no GPU object is created at module import time.
 */
export function getWorldMaskDataTexture(): DataTexture {
  if (cachedMaskTexture) return cachedMaskTexture;
  if (!maskBytes) {
    maskBytes = createDefaultMaskBytes();
  }
  const tex = new DataTexture(maskBytes, DEM_SIZE, DEM_SIZE, RGBAFormat, UnsignedByteType);
  tex.flipY = false;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.colorSpace = NoColorSpace;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  cachedMaskTexture = tex;
  return tex;
}
