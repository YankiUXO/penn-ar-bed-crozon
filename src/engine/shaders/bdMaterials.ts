import * as THREE from 'three';
import {
  SEA_STACKS,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  WORLD_SIZE_X,
  WORLD_SIZE_Z,
  YEUN_WATER_LEVEL,
} from '../../config/crozonWorld';
import { getWorldMaskDataTexture } from '../../config/finistereDem';

export type BdTextureKind = 'granite' | 'masonry' | 'wood' | 'terrain' | 'hatch' | 'none';

export interface BdToonMaterialOptions {
  emissive?: string | number;
  emissiveIntensity?: number;
  hatch?: boolean;
  textureKind?: BdTextureKind;
  textureRepeat?: number | [number, number];
  hatchRepeat?: number;
  bumpScale?: number;
  rimColor?: string | number;
  rimStrength?: number;
  rimPower?: number;
  doubleSide?: boolean;
  vertexColors?: boolean;
  transparent?: boolean;
  opacity?: number;
}

let cachedToonGradient: THREE.DataTexture | null = null;
let cachedCrosshatchTexture: THREE.Texture | null = null;
let cachedGraniteTexture: THREE.Texture | null = null;
let cachedMasonryTexture: THREE.Texture | null = null;
let cachedWoodTexture: THREE.Texture | null = null;
let cachedTerrainTexture: THREE.Texture | null = null;
let cachedPaintedSkyTexture: THREE.Texture | null = null;

const cachedOutlineMaterials = new Map<string, THREE.MeshBasicMaterial>();
const repeatedTextureCache = new Map<string, THREE.Texture>();

function createPrng(initialSeed: number): () => number {
  let seed = initialSeed;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function makeFallbackTexture(r: number, g: number, b: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function getRepeatedTexture(
  cachePrefix: string,
  baseTex: THREE.Texture,
  repeat: number | [number, number]
): THREE.Texture {
  const rx = Array.isArray(repeat) ? repeat[0] : repeat;
  const ry = Array.isArray(repeat) ? repeat[1] : repeat;
  if (rx === 1 && ry === 1) return baseTex;

  const key = `${cachePrefix}:${rx}x${ry}`;
  const existing = repeatedTextureCache.get(key);
  if (existing) return existing;

  const cloned = baseTex.clone();
  cloned.wrapS = THREE.RepeatWrapping;
  cloned.wrapT = THREE.RepeatWrapping;
  cloned.repeat.set(rx, ry);
  cloned.needsUpdate = true;
  repeatedTextureCache.set(key, cloned);
  return cloned;
}

/**
 * 4-band grim 14th-century Finistère dark-gouache ramp (NearestFilter) for MeshToonMaterial.
 * Preserves readable damp slate shadows so dip-pen hatching & stone fissures stay crisp.
 */
export function createToonGradientTexture(): THREE.DataTexture {
  if (cachedToonGradient) return cachedToonGradient;

  const bands: Array<[number, number, number]> = [
    [104, 114, 122],
    [150, 158, 164],
    [200, 204, 202],
    [244, 245, 238],
  ];
  const data = new Uint8Array(bands.length * 4);
  for (let i = 0; i < bands.length; i++) {
    data[i * 4 + 0] = bands[i][0];
    data[i * 4 + 1] = bands[i][1];
    data[i * 4 + 2] = bands[i][2];
    data[i * 4 + 3] = 255;
  }

  const texture = new THREE.DataTexture(data, bands.length, 1, THREE.RGBAFormat);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;

  cachedToonGradient = texture;
  return texture;
}

/**
 * Procedural CanvasTexture with crisp Franco-Belgian fine pen cross-hatching & weathered paper grain.
 */
export function createCrosshatchTexture(repeat: number | [number, number] = 1): THREE.Texture {
  if (!cachedCrosshatchTexture) {
    if (typeof document === 'undefined') {
      cachedCrosshatchTexture = makeFallbackTexture(220, 218, 212);
    } else {
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.fillStyle = '#e0dfd8';
        ctx.fillRect(0, 0, size, size);

        const rand = createPrng(48271);

        for (let i = 0; i < 90; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const w = 18 + rand() * 34;
          const h = 3 + rand() * 6;
          ctx.fillStyle =
            rand() > 0.5 ? 'rgba(98, 106, 108, 0.06)' : 'rgba(244, 244, 238, 0.08)';
          for (const ox of [-size, 0, size]) {
            ctx.fillRect(x + ox, y, w, h);
          }
        }

        ctx.strokeStyle = 'rgba(18, 22, 26, 0.16)';
        ctx.lineWidth = 0.85;
        for (let i = -size; i < size * 2; i += 7) {
          const jitter = (rand() - 0.5) * 1.6;
          ctx.beginPath();
          ctx.moveTo(i + jitter, 0);
          ctx.lineTo(i - size + jitter, size);
          ctx.stroke();
        }

        ctx.strokeStyle = 'rgba(16, 20, 24, 0.12)';
        ctx.lineWidth = 0.75;
        for (let i = 0; i < 85; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const len = 9 + rand() * 18;
          for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
              ctx.beginPath();
              ctx.moveTo(x + ox, y + oy);
              ctx.lineTo(x + ox + len * 0.82, y + oy + len * 0.52);
              ctx.stroke();
            }
          }
        }

        for (let i = 0; i < 550; i++) {
          const x = Math.floor(rand() * size);
          const y = Math.floor(rand() * size);
          ctx.fillStyle = rand() > 0.45 ? 'rgba(24, 28, 30, 0.08)' : 'rgba(245, 245, 238, 0.09)';
          ctx.fillRect(x, y, 1.5, 1.5);
        }
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      cachedCrosshatchTexture = tex;
    }
  }

  return getRepeatedTexture('hatch', cachedCrosshatchTexture, repeat);
}

/**
 * Craggy organic Breton coastal granite texture: multi-directional angular cleavage facets,
 * natural fractured joints, coastal sea lichen, and fine dip-pen cross-hatching.
 */
export function createGraniteRockTexture(repeat: number | [number, number] = 1): THREE.Texture {
  if (!cachedGraniteTexture) {
    if (typeof document === 'undefined') {
      cachedGraniteTexture = makeFallbackTexture(214, 218, 214);
    } else {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        const rand = createPrng(91423);

        ctx.fillStyle = '#d6dad6';
        ctx.fillRect(0, 0, size, size);

        for (let i = 0; i < 65; i++) {
          const cx = rand() * size;
          const cy = rand() * size;
          const rx = 22 + rand() * 58;
          const ry = 14 + rand() * 34;
          const rot = (rand() - 0.5) * 0.7;
          const tone = rand();
          const fill =
            tone < 0.35
              ? 'rgba(72, 80, 86, 0.16)'
              : tone < 0.72
              ? 'rgba(232, 234, 228, 0.15)'
              : 'rgba(98, 106, 94, 0.14)';

          for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
              ctx.save();
              ctx.translate(cx + ox, cy + oy);
              ctx.rotate(rot);
              ctx.fillStyle = fill;
              ctx.beginPath();
              ctx.moveTo(-rx * 0.85, -ry * 0.5);
              ctx.lineTo(rx * 0.65, -ry * 0.7);
              ctx.lineTo(rx * 0.95, ry * 0.3);
              ctx.lineTo(-rx * 0.45, ry * 0.8);
              ctx.closePath();
              ctx.fill();
              ctx.restore();
            }
          }
        }

        for (let i = 0; i < 14; i++) {
          let x = rand() * size;
          let y = rand() * size;
          const segs = 6 + Math.floor(rand() * 5);
          const pts: Array<[number, number]> = [[x, y]];
          for (let s = 0; s < segs; s++) {
            x += 22 + rand() * 36;
            y += (rand() - 0.5) * 14;
            pts.push([x, y]);
          }
          for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
              ctx.strokeStyle = 'rgba(242, 244, 238, 0.28)';
              ctx.lineWidth = 2.0;
              ctx.beginPath();
              pts.forEach(([px, py], idx) => {
                if (idx === 0) ctx.moveTo(px + ox, py + oy - 1.8);
                else ctx.lineTo(px + ox, py + oy - 1.8);
              });
              ctx.stroke();

              ctx.strokeStyle = 'rgba(18, 23, 27, 0.52)';
              ctx.lineWidth = 1.5;
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.beginPath();
              pts.forEach(([px, py], idx) => {
                if (idx === 0) ctx.moveTo(px + ox, py + oy);
                else ctx.lineTo(px + ox, py + oy);
              });
              ctx.stroke();
            }
          }
        }

        for (let c = 0; c < 18; c++) {
          let x = rand() * size;
          let y = rand() * size;
          const segs = 5 + Math.floor(rand() * 6);
          const drift = (rand() - 0.5) * 28;
          const pts: Array<[number, number]> = [[x, y]];
          for (let s = 0; s < segs; s++) {
            x += drift + (rand() - 0.5) * 22;
            y += 14 + rand() * 24;
            pts.push([x, y]);
          }
          for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
              ctx.strokeStyle = 'rgba(14, 18, 22, 0.58)';
              ctx.lineWidth = 1.4;
              ctx.beginPath();
              pts.forEach(([px, py], idx) => {
                if (idx === 0) ctx.moveTo(px + ox, py + oy);
                else ctx.lineTo(px + ox, py + oy);
              });
              ctx.stroke();
            }
          }
        }

        ctx.strokeStyle = 'rgba(18, 22, 26, 0.22)';
        ctx.lineWidth = 0.85;
        for (let i = 0; i < 150; i++) {
          const cx = rand() * size;
          const cy = rand() * size;
          const lines = 3 + Math.floor(rand() * 5);
          const len = 10 + rand() * 16;
          for (let l = 0; l < lines; l++) {
            const lx = cx + l * 4.0;
            const ly = cy + l * 1.2;
            for (const ox of [-size, 0, size]) {
              for (const oy of [-size, 0, size]) {
                ctx.beginPath();
                ctx.moveTo(lx + ox, ly + oy);
                ctx.lineTo(lx + ox - len * 0.55, ly + oy + len * 0.85);
                ctx.stroke();
              }
            }
          }
        }

        for (let i = 0; i < 1600; i++) {
          const x = Math.floor(rand() * size);
          const y = Math.floor(rand() * size);
          ctx.fillStyle = rand() > 0.48 ? 'rgba(20, 24, 28, 0.16)' : 'rgba(235, 238, 232, 0.16)';
          ctx.fillRect(x, y, 1.6, 1.6);
        }
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      cachedGraniteTexture = tex;
    }
  }

  return getRepeatedTexture('granite', cachedGraniteTexture, repeat);
}

/**
 * Grim 14th-century weathered Breton granite fieldstone / rubble masonry (512×512 seamless):
 * 9 variable-height courses mixing tall fieldstones with narrow slate pinning courses,
 * irregular 8-vertex chipped polygons, varied-weight charcoal mortar ink, gouache highlights,
 * fractures, dip-pen cross-hatching, olive-moss pockets, and damp rainwater streaks.
 */
export function createMasonryTexture(repeat: number | [number, number] = 1): THREE.Texture {
  if (!cachedMasonryTexture) {
    if (typeof document === 'undefined') {
      cachedMasonryTexture = makeFallbackTexture(154, 160, 158);
    } else {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        const rand = createPrng(314159);

        // Deep charcoal mortar bed with weathered lime/sand grit
        ctx.fillStyle = '#161c20';
        ctx.fillRect(0, 0, size, size);
        for (let i = 0; i < 420; i++) {
          const gx = rand() * size;
          const gy = rand() * size;
          ctx.fillStyle =
            rand() > 0.42 ? 'rgba(54, 62, 64, 0.28)' : 'rgba(12, 16, 19, 0.35)';
          ctx.fillRect(gx, gy, 2 + rand() * 3.5, 2 + rand() * 3.0);
        }

        // 9 variable-height stone courses summing cleanly to 512
        const courseHeights = [68, 42, 64, 52, 70, 38, 60, 54, 64];
        const granitePalette = [
          '#a6aba4',
          '#939a97',
          '#b3b7ad',
          '#828b8a',
          '#9a9e95',
          '#8a918e',
        ];
        const slatePalette = ['#7d878b', '#878f90', '#939a97', '#757f84', '#8a918e'];

        const courseSeamPhase = courseHeights.map(() => rand() * Math.PI * 2);
        const courseSeamFreq = courseHeights.map(() => (rand() > 0.5 ? 2 : 3));
        const seamWave = (courseIdx: number, x: number): number => {
          const idx = ((courseIdx % courseHeights.length) + courseHeights.length) % courseHeights.length;
          return (
            Math.sin((x / size) * Math.PI * 2 * courseSeamFreq[idx] + courseSeamPhase[idx]) * 2.8 +
            Math.cos((x / size) * Math.PI * 4 - courseSeamPhase[idx] * 0.7) * 1.1
          );
        };

        let yCursor = 0;
        for (let r = 0; r < courseHeights.length; r++) {
          const rowH = courseHeights[r];
          const isPinning = rowH <= 42;
          const y0 = yCursor;
          yCursor += rowH;

          // Build exact-sum column widths wrapping seamlessly across x = 0..512
          const targetCols = isPinning
            ? 6 + Math.floor(rand() * 3)
            : rowH >= 64
            ? 4 + Math.floor(rand() * 2)
            : 5 + Math.floor(rand() * 2);

          const rawWidths: number[] = [];
          let rawSum = 0;
          for (let c = 0; c < targetCols; c++) {
            const rw = isPinning ? 0.75 + rand() * 0.75 : 0.72 + rand() * 0.92;
            rawWidths.push(rw);
            rawSum += rw;
          }
          const widths = rawWidths.map((rw) => (rw / rawSum) * size);
          const rowOffset = rand() * size;

          let xCursor = rowOffset;
          for (let c = 0; c < targetCols; c++) {
            const cellW = widths[c];
            const gapX = 2.6 + rand() * 2.2;
            const gapY = 2.4 + rand() * 1.8;
            const bx = xCursor + gapX;
            const bw = Math.max(22, cellW - gapX * 2);
            const by = y0 + gapY;
            const bh = Math.max(18, rowH - gapY * 2);
            xCursor += cellW;

            // Irregular 8-vertex chipped fieldstone polygon (deterministic per stone)
            const chipTL = Math.min(bw * 0.14, 3 + rand() * 7.5);
            const chipTR = Math.min(bw * 0.14, 3 + rand() * 7.5);
            const chipBR = Math.min(bw * 0.14, 3 + rand() * 7.5);
            const chipBL = Math.min(bw * 0.14, 3 + rand() * 7.5);
            const midTopT = 0.36 + rand() * 0.28;
            const midBotT = 0.34 + rand() * 0.32;
            const midRightT = 0.36 + rand() * 0.28;
            const midLeftT = 0.36 + rand() * 0.28;

            const jMT = (rand() - 0.5) * 3.8;
            const jMB = (rand() - 0.5) * 3.8;
            const jML = (rand() - 0.5) * 3.6;
            const jMR = (rand() - 0.5) * 3.6;
            const jTL = (rand() - 0.5) * 2.6;
            const jTR = (rand() - 0.5) * 2.6;
            const jBR = (rand() - 0.5) * 2.6;
            const jBL = (rand() - 0.5) * 2.6;

            const ptsBase: Array<[number, number]> = [
              [bx + chipTL, by + seamWave(r, bx + chipTL) + jTL],
              [bx + bw * midTopT, by + seamWave(r, bx + bw * midTopT) + jMT],
              [bx + bw - chipTR, by + seamWave(r, bx + bw - chipTR) + jTR],
              [bx + bw + jMR, by + bh * midRightT],
              [bx + bw - chipBR, by + bh + seamWave(r + 1, bx + bw - chipBR) + jBR],
              [bx + bw * midBotT, by + bh + seamWave(r + 1, bx + bw * midBotT) + jMB],
              [bx + chipBL, by + bh + seamWave(r + 1, bx + chipBL) + jBL],
              [bx + jML, by + bh * midLeftT],
            ];

            const palette = isPinning && rand() > 0.3 ? slatePalette : granitePalette;
            const baseTone = palette[Math.floor(rand() * palette.length)];
            const edgeWidths = ptsBase.map(() => 1.7 + rand() * 1.45);
            const hasFracture = rand() > (isPinning ? 0.62 : 0.44);
            const fracPts: Array<[number, number]> = [];
            if (hasFracture) {
              const horiz = isPinning || rand() > 0.52;
              let fx = horiz ? bx + bw * (0.14 + rand() * 0.18) : bx + bw * (0.28 + rand() * 0.44);
              let fy = horiz ? by + bh * (0.26 + rand() * 0.48) : by + bh * (0.14 + rand() * 0.18);
              const segs = 3 + Math.floor(rand() * 3);
              fracPts.push([fx, fy]);
              for (let s = 0; s < segs; s++) {
                fx += horiz ? bw * (0.14 + rand() * 0.14) : (rand() - 0.5) * 11;
                fy += horiz ? (rand() - 0.5) * 8.5 : bh * (0.16 + rand() * 0.16);
                fracPts.push([fx, fy]);
              }
            }

            const hatchCount = (isPinning ? 3 : 5) + Math.floor(rand() * (isPinning ? 4 : 6));
            const hatchSlant = 0.42 + rand() * 0.24;
            const hasCrossHatch = rand() > 0.58;
            const hatchStart = bx + 4 + rand() * 8;
            const hatchSpan = Math.max(12, bw - 10);
            const mossPockets: Array<{ mx: number; my: number; rx: number; ry: number; rot: number; lichen: boolean }> = [];
            if (rand() > 0.54) {
              const count = 1 + (rand() > 0.68 ? 1 : 0);
              for (let m = 0; m < count; m++) {
                const vtx = ptsBase[Math.floor(rand() * ptsBase.length)];
                mossPockets.push({
                  mx: vtx[0] + (rand() - 0.5) * 6,
                  my: vtx[1] + (rand() - 0.5) * 3,
                  rx: 5.5 + rand() * 11.5,
                  ry: 2.6 + rand() * 4.2,
                  rot: (rand() - 0.5) * 0.6,
                  lichen: rand() > 0.52,
                });
              }
            }

            const drawYOffsets =
              r === 0 ? [0, size] : r === courseHeights.length - 1 ? [-size, 0] : [0];

            for (const oy of drawYOffsets) {
              for (const ox of [-size, 0, size]) {
                const minX = Math.min(...ptsBase.map((p) => p[0] + ox));
                const maxX = Math.max(...ptsBase.map((p) => p[0] + ox));
                if (maxX < -16 || minX > size + 16) continue;

                // Build stone path
                ctx.save();
                ctx.beginPath();
                for (let i = 0; i < ptsBase.length; i++) {
                  const px = ptsBase[i][0] + ox;
                  const py = ptsBase[i][1] + oy;
                  if (i === 0) ctx.moveTo(px, py);
                  else ctx.lineTo(px, py);
                }
                ctx.closePath();

                ctx.fillStyle = baseTone;
                ctx.fill();

                ctx.clip();

                // Top gouache highlight wash
                const topGrad = ctx.createLinearGradient(0, by + oy, 0, by + oy + bh * 0.45);
                topGrad.addColorStop(0, 'rgba(228, 232, 224, 0.28)');
                topGrad.addColorStop(1, 'rgba(228, 232, 224, 0.0)');
                ctx.fillStyle = topGrad;
                ctx.fillRect(bx + ox - 8, by + oy - 8, bw + 16, bh * 0.55);

                // Lower crevice shading wash
                const botGrad = ctx.createLinearGradient(0, by + oy + bh * 0.42, 0, by + oy + bh + 4);
                botGrad.addColorStop(0, 'rgba(18, 24, 28, 0.0)');
                botGrad.addColorStop(1, 'rgba(18, 24, 28, 0.36)');
                ctx.fillStyle = botGrad;
                ctx.fillRect(bx + ox - 8, by + oy + bh * 0.4, bw + 16, bh * 0.72);

                // Subtle angled mineral wash patch inside fieldstone
                ctx.fillStyle =
                  c % 2 === 0 ? 'rgba(68, 76, 78, 0.10)' : 'rgba(224, 226, 218, 0.10)';
                ctx.beginPath();
                ctx.ellipse(
                  bx + ox + bw * 0.38,
                  by + oy + bh * 0.38,
                  bw * 0.42,
                  bh * 0.28,
                  -0.18,
                  0,
                  Math.PI * 2
                );
                ctx.fill();

                // Internal stone fracture crack with faint bevel highlight
                if (fracPts.length > 1) {
                  ctx.lineCap = 'round';
                  ctx.lineJoin = 'round';
                  ctx.strokeStyle = 'rgba(228, 232, 224, 0.20)';
                  ctx.lineWidth = 1.25;
                  ctx.beginPath();
                  for (let s = 0; s < fracPts.length; s++) {
                    const fx = fracPts[s][0] + ox - 0.8;
                    const fy = fracPts[s][1] + oy - 0.9;
                    if (s === 0) ctx.moveTo(fx, fy);
                    else ctx.lineTo(fx, fy);
                  }
                  ctx.stroke();

                  ctx.strokeStyle = 'rgba(18, 23, 27, 0.50)';
                  ctx.lineWidth = 1.05;
                  ctx.beginPath();
                  for (let s = 0; s < fracPts.length; s++) {
                    const fx = fracPts[s][0] + ox;
                    const fy = fracPts[s][1] + oy;
                    if (s === 0) ctx.moveTo(fx, fy);
                    else ctx.lineTo(fx, fy);
                  }
                  ctx.stroke();
                }

                // Diagonal dip-pen cross-hatching strokes inside shadowed lower half
                ctx.strokeStyle = 'rgba(16, 21, 25, 0.28)';
                ctx.lineWidth = 0.85;
                ctx.lineCap = 'round';
                const step = hatchSpan / Math.max(1, hatchCount);
                for (let k = 0; k < hatchCount; k++) {
                  const hx = hatchStart + ox + k * step;
                  const len = bh * (0.28 + (k % 3) * 0.08);
                  ctx.beginPath();
                  ctx.moveTo(hx, by + oy + bh + 1);
                  ctx.lineTo(hx + len * hatchSlant, by + oy + bh - len);
                  ctx.stroke();
                }
                if (hasCrossHatch) {
                  ctx.strokeStyle = 'rgba(16, 21, 25, 0.17)';
                  ctx.lineWidth = 0.72;
                  const cCount = Math.max(2, Math.floor(hatchCount * 0.55));
                  for (let k = 0; k < cCount; k++) {
                    const hx = bx + ox + bw * 0.45 + k * 7.5;
                    ctx.beginPath();
                    ctx.moveTo(hx, by + oy + bh * 0.62);
                    ctx.lineTo(hx - 10, by + oy + bh * 0.94);
                    ctx.stroke();
                  }
                }

                ctx.restore();

                // Crisp top-edge pale bevel stroke along upper ridge
                ctx.strokeStyle = 'rgba(226, 230, 222, 0.18)';
                ctx.lineWidth = 1.1;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(ptsBase[0][0] + ox, ptsBase[0][1] + oy + 1.4);
                ctx.lineTo(ptsBase[1][0] + ox, ptsBase[1][1] + oy + 1.4);
                ctx.lineTo(ptsBase[2][0] + ox, ptsBase[2][1] + oy + 1.4);
                ctx.stroke();

                // Varied-weight hand-inked charcoal mortar outline (#161c20)
                ctx.strokeStyle = '#161c20';
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                for (let i = 0; i < ptsBase.length; i++) {
                  const p0 = ptsBase[i];
                  const p1 = ptsBase[(i + 1) % ptsBase.length];
                  ctx.lineWidth = edgeWidths[i];
                  ctx.beginPath();
                  ctx.moveTo(p0[0] + ox, p0[1] + oy);
                  ctx.lineTo(p1[0] + ox, p1[1] + oy);
                  ctx.stroke();
                }

                // Lichen / olive-moss pockets tucked into mortar joints
                for (let m = 0; m < mossPockets.length; m++) {
                  const mp = mossPockets[m];
                  ctx.fillStyle = 'rgba(58, 76, 38, 0.54)';
                  ctx.beginPath();
                  ctx.ellipse(mp.mx + ox, mp.my + oy, mp.rx, mp.ry, mp.rot, 0, Math.PI * 2);
                  ctx.fill();
                  if (mp.lichen) {
                    ctx.fillStyle = 'rgba(134, 145, 108, 0.36)';
                    ctx.beginPath();
                    ctx.ellipse(
                      mp.mx + ox + mp.rx * 0.25,
                      mp.my + oy - mp.ry * 0.2,
                      mp.rx * 0.48,
                      mp.ry * 0.52,
                      -mp.rot,
                      0,
                      Math.PI * 2
                    );
                    ctx.fill();
                  }
                }
              }
            }
          }
        }

        // Seamless damp vertical rainwater streaks
        for (let i = 0; i < 34; i++) {
          const sx = rand() * size;
          const sw = 2.5 + rand() * 8.5;
          const peakA = 0.11 + rand() * 0.10;
          const grad = ctx.createLinearGradient(0, 0, 0, size);
          grad.addColorStop(0, `rgba(18, 24, 28, ${peakA.toFixed(3)})`);
          grad.addColorStop(0.35, 'rgba(18, 24, 28, 0.03)');
          grad.addColorStop(0.68, `rgba(18, 24, 28, ${(peakA * 0.72).toFixed(3)})`);
          grad.addColorStop(1, `rgba(18, 24, 28, ${peakA.toFixed(3)})`);
          ctx.fillStyle = grad;
          for (const ox of [-size, 0, size]) {
            ctx.fillRect(sx + ox, 0, sw, size);
          }
        }

        // Fine granite mineral grit & paper tooth stipple
        for (let i = 0; i < 1100; i++) {
          const x = rand() * size;
          const y = rand() * size;
          ctx.fillStyle =
            rand() > 0.48 ? 'rgba(16, 20, 24, 0.16)' : 'rgba(220, 224, 218, 0.13)';
          ctx.fillRect(x, y, 1.5, 1.5);
        }
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      cachedMasonryTexture = tex;
    }
  }

  return getRepeatedTexture('masonry', cachedMasonryTexture, repeat);
}

/**
 * Wet weathered tarred medieval Breton oak planks with heavy ink seams, wood grain & forged iron nails.
 */
export function createWeatheredWoodTexture(repeat: number | [number, number] = 1): THREE.Texture {
  if (!cachedWoodTexture) {
    if (typeof document === 'undefined') {
      cachedWoodTexture = makeFallbackTexture(178, 166, 150);
    } else {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        const rand = createPrng(77821);
        ctx.fillStyle = '#c8bdab';
        ctx.fillRect(0, 0, size, size);

        const planks = 6;
        const plankH = size / planks;
        const plankTints = ['#cbc0af', '#beb3a1', '#b0a492', '#c3b8a6', '#b7a895'];

        for (let p = 0; p < planks; p++) {
          const y0 = p * plankH;
          ctx.fillStyle = plankTints[p % plankTints.length];
          ctx.fillRect(0, y0, size, plankH);

          for (let g = 0; g < 20; g++) {
            const gy = y0 + 4 + rand() * (plankH - 8);
            ctx.strokeStyle =
              rand() > 0.3 ? 'rgba(38, 28, 20, 0.25)' : 'rgba(228, 222, 208, 0.18)';
            ctx.lineWidth = 0.9 + rand() * 1.4;
            ctx.beginPath();
            ctx.moveTo(0, gy);
            const amp = 1.5 + rand() * 3.5;
            const phase = rand() * Math.PI * 2;
            for (let x = 0; x <= size; x += 24) {
              const wy = gy + Math.sin((x / size) * Math.PI * 2 + phase) * amp;
              ctx.lineTo(x, wy);
            }
            ctx.stroke();
          }

          if (rand() > 0.45) {
            const kx = 40 + rand() * (size - 80);
            const ky = y0 + plankH * (0.3 + rand() * 0.4);
            ctx.strokeStyle = 'rgba(28, 20, 14, 0.44)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.ellipse(kx, ky, 14 + rand() * 10, 5 + rand() * 3, 0, 0, Math.PI * 2);
            ctx.stroke();
          }

          const jointX = ((p * 173 + 90) % (size - 90)) + 45;
          ctx.strokeStyle = 'rgba(14, 16, 18, 0.74)';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(jointX, y0);
          ctx.lineTo(jointX, y0 + plankH);
          ctx.stroke();

          for (const nx of [jointX - 14, jointX + 14]) {
            for (const ny of [y0 + plankH * 0.28, y0 + plankH * 0.72]) {
              ctx.fillStyle = '#15181c';
              ctx.beginPath();
              ctx.arc(nx, ny, 3.4, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = 'rgba(220, 224, 220, 0.22)';
              ctx.beginPath();
              ctx.arc(nx - 1, ny - 1, 1.2, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          ctx.strokeStyle = 'rgba(12, 14, 16, 0.80)';
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.moveTo(0, y0);
          ctx.lineTo(size, y0);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(228, 225, 214, 0.18)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(0, y0 + 2.5);
          ctx.lineTo(size, y0 + 2.5);
          ctx.stroke();
        }
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      cachedWoodTexture = tex;
    }
  }

  return getRepeatedTexture('wood', cachedWoodTexture, repeat);
}

/**
 * Fine painterly watercolor & pen-grain terrain texture (backwards-compatible, ZERO giant dots).
 */
export function createTerrainSplatTexture(repeat: number | [number, number] = 1): THREE.Texture {
  if (!cachedTerrainTexture) {
    if (typeof document === 'undefined') {
      cachedTerrainTexture = makeFallbackTexture(228, 228, 222);
    } else {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        const rand = createPrng(55109);
        ctx.fillStyle = '#e5e5de';
        ctx.fillRect(0, 0, size, size);

        ctx.strokeStyle = 'rgba(24, 28, 28, 0.18)';
        ctx.lineWidth = 0.9;
        ctx.lineCap = 'round';
        for (let i = 0; i < 420; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const len = 5 + rand() * 11;
          const tilt = 0.25 + (rand() - 0.5) * 0.55;
          for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
              ctx.beginPath();
              ctx.moveTo(x + ox, y + oy);
              ctx.lineTo(x + ox + Math.sin(tilt) * len, y + oy - Math.cos(tilt) * len);
              ctx.stroke();
            }
          }
        }

        for (let i = 0; i < 1600; i++) {
          const x = rand() * size;
          const y = rand() * size;
          ctx.fillStyle = rand() > 0.5 ? 'rgba(28, 32, 32, 0.10)' : 'rgba(250, 250, 244, 0.12)';
          ctx.fillRect(x, y, 1.5, 1.5);
        }
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      cachedTerrainTexture = tex;
    }
  }

  return getRepeatedTexture('terrain', cachedTerrainTexture, repeat);
}

/**
 * Monumental Animated GLSL Franco-Belgian Dark-Fantasy Storm Sky Dome Shader (V5):
 * Directly evokes cliff-menhir.jpeg & cove-boat.jpeg:
 * - Multi-octave domain-warped fBM volumetric-lit drifting storm cloud banks
 * - Bruised iron-slate & indigo-charcoal cloud bellies (#1b2329 -> #36434a)
 * - Luminous silver-ochre storm-break rifts (#c6c4b2) & backlit silver cloud rims above the northern Atlantic
 * - Animated distant slanting rain-curtains drifting across the horizon
 * - Dynamic uLightning illuminating internal cloud fractures during distant storm flashes!
 */
export function createBretonSkyShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uLightning: { value: 0 },
      uSquall: { value: 0 },
      uStormBreak: { value: 0 },
      uZenithColor: { value: new THREE.Color('#1b2329') },
      uMidCloudColor: { value: new THREE.Color('#36434a') },
      uCloudRimColor: { value: new THREE.Color('#9ea9ab') },
      uRiftGlowColor: { value: new THREE.Color('#c6c4b2') },
      uFogColor: { value: new THREE.Color('#4a575c') },
      uBreakDir: { value: new THREE.Vector3(0.42, 0.18, -0.89).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uLightning;
      uniform float uSquall;
      uniform float uStormBreak;
      uniform vec3 uZenithColor;
      uniform vec3 uMidCloudColor;
      uniform vec3 uCloudRimColor;
      uniform vec3 uRiftGlowColor;
      uniform vec3 uFogColor;
      uniform vec3 uBreakDir;

      varying vec3 vDir;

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

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 5; i++) {
          v += a * vnoise(p);
          p = rot * p * 2.04 + vec2(7.3, -4.1);
          a *= 0.49;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float elev = clamp(d.y, 0.0, 1.0);
        vec3 breakD = normalize(uBreakDir);

        // Dynamic weather sky base: darker iron-black during squall, luminous silver-slate during storm_break
        vec3 zenithDyn = mix(uZenithColor, uZenithColor * 0.62, uSquall);
        zenithDyn = mix(zenithDyn, vec3(0.24, 0.31, 0.36), uStormBreak * 0.65);
        vec3 midDyn = mix(uMidCloudColor, uMidCloudColor * 0.72, uSquall);
        midDyn = mix(midDyn, vec3(0.36, 0.43, 0.47), uStormBreak * 0.55);

        vec3 skyCol = mix(uFogColor * 1.18, midDyn, smoothstep(0.02, 0.28, elev));
        skyCol = mix(skyCol, zenithDyn, smoothstep(0.24, 0.82, elev));

        // Luminous silver-ochre / pale-gold storm-break rift low over the northern Atlantic headland
        float sunDot = max(dot(d, breakD), 0.0);
        float riftWide = pow(sunDot, mix(4.0, 2.4, uStormBreak)) * smoothstep(-0.02, 0.14, d.y) * (1.0 - smoothstep(0.24, 0.68, elev));
        float riftCore = pow(sunDot, mix(16.0, 9.0, uStormBreak)) * smoothstep(0.0, 0.10, d.y) * (1.0 - smoothstep(0.18, 0.48, elev));
        vec3 breakTint = mix(uRiftGlowColor, vec3(0.95, 0.90, 0.74), uStormBreak);
        float breakGain = (1.0 - uSquall * 0.55) * (1.0 + uStormBreak * 0.75);
        skyCol = mix(skyCol, breakTint * 0.94, clamp(riftWide * 0.72 * breakGain, 0.0, 0.88));
        skyCol = mix(skyCol, breakTint * 1.24, clamp(riftCore * 0.86 * breakGain, 0.0, 0.94));

        // Project sky dome onto curved cloud plane for natural horizon perspective
        vec2 domeUv = d.xz / (elev + 0.19);
        float windMult = 1.0 + uSquall * 0.85;
        vec2 windFlow = vec2(uTime * 0.016 * windMult, -uTime * 0.007 * windMult);

        vec2 warp = vec2(
          fbm(domeUv * 0.65 + windFlow),
          fbm(domeUv * 0.65 - windFlow * 0.8 + vec2(5.2, 1.7))
        );
        float cloudBase = fbm(domeUv * 1.15 + (warp - 0.5) * 1.1 + windFlow * 1.35);
        vec2 lightStep = normalize(breakD.xz) * 0.14;
        float cloudLitSample = fbm((domeUv + lightStep) * 1.15 + (warp - 0.5) * 1.1 + windFlow * 1.35);

        float horizonCloudMask = smoothstep(0.02, 0.18, elev);
        float coverLow = mix(0.36, 0.24, uSquall) + uStormBreak * 0.14;
        float density = smoothstep(coverLow, coverLow + 0.36, cloudBase) * horizonCloudMask;
        float darkBelly = smoothstep(0.54 - uSquall * 0.10, 0.84 - uSquall * 0.08, cloudBase) * horizonCloudMask;
        float silverRim = clamp((cloudBase - cloudLitSample) * 2.8, 0.0, 1.0) * smoothstep(0.34, 0.66, cloudBase) * horizonCloudMask;

        vec3 cloudShaded = mix(midDyn, zenithDyn * 0.82, darkBelly * 0.88);
        vec3 rimTint = mix(uCloudRimColor, breakTint * 1.15, pow(sunDot, 2.0) * (0.72 + uStormBreak * 0.28));
        cloudShaded = mix(cloudShaded, rimTint, silverRim * (0.58 + pow(sunDot, 3.0) * 0.42 + uStormBreak * 0.28));

        // Part clouds dramatically over the northern horizon rift during storm_break
        float cloudPart = riftCore * (0.52 + uStormBreak * 0.38) + riftWide * uStormBreak * 0.28;
        float cloudOpacity = density * clamp(1.0 - cloudPart, 0.15, 1.0);
        vec3 col = mix(skyCol, cloudShaded, clamp(cloudOpacity * 0.92, 0.0, 0.94));

        float fineWisp = smoothstep(0.58, 0.76, fbm(domeUv * 2.8 + windFlow * 2.1));
        col = mix(col, rimTint * 0.98, fineWisp * (1.0 - darkBelly) * horizonCloudMask * (0.18 + uStormBreak * 0.14));

        // Dynamic sheet-lightning illuminating internal cloud fractures in the storm deck
        float boltCell = smoothstep(0.56, 0.82, fbm(domeUv * 1.65 - vec2(2.4, 4.1)));
        float fracture = pow(1.0 - abs(cloudBase * 2.0 - 1.0), 4.0) * horizonCloudMask;
        vec3 lightningGlow = vec3(0.76, 0.86, 0.92) * (boltCell * 0.48 + fracture * 1.05) * uLightning;
        col += lightningGlow * (0.55 + pow(sunDot, 2.0) * 0.5);

        // Animated distant slanting rain-curtains (thicker during squall, gentle during storm_break)
        float azimuth = atan(d.x, d.z);
        float slantCoord = azimuth * 14.0 + elev * 24.0 - uTime * (0.45 + uSquall * 0.35);
        float rainCurtain = smoothstep(0.45, 0.82, vnoise(vec2(slantCoord, elev * 3.0 + uTime * 0.08)));
        float rainBand = smoothstep(0.0, 0.07, elev) * (1.0 - smoothstep(0.10, 0.30, elev));
        float rainCurtainStrength = 0.34 * (1.0 + uSquall * 0.45) * (1.0 - uStormBreak * 0.65);
        col = mix(col, uFogColor * 0.78, rainCurtain * rainBand * rainCurtainStrength);

        float horizonFog = 1.0 - smoothstep(-0.02, 0.13, d.y);
        col = mix(col, uFogColor, horizonFog);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}

/**
 * Legacy cached painted sky texture (kept exported for backwards compatibility).
 */
export function createPaintedSkyTexture(): THREE.Texture {
  if (cachedPaintedSkyTexture) return cachedPaintedSkyTexture;
  cachedPaintedSkyTexture = makeFallbackTexture(74, 87, 92);
  return cachedPaintedSkyTexture;
}

/**
 * Multi-Biome Painterly World-Space Finistère Terrain Material (V11):
 * Uses MeshToonMaterial + onBeforeCompile so it natively receives Three.js shadows,
 * point lights (belt/pier/chapel/calvaire lanterns), hemisphere light & fog, with:
 * - Baked 512x512 RGBA biome/trail/bog/cliff mask (uWorldMaskTex, flipY=false)
 * - 5 bleak dark-fantasy gouache biomes:
 *   1. Wet Sand / Shingle / Kelp (low elevation near ocean or V10 cove)
 *   2. Coastal Cliff Granite (steep slope or cliff mask, organic angular cleavage — zero horizontal striping!)
 *   3. Heather & Gorse Landes (olive-moss peat, mauve heather, dark-ochre gorse patches)
 *   4. Yeun Elez Dark Peat Bog (wet chocolate-black peat & mossy sedge around YEUN_WATER_LEVEL)
 *   5. Quartz / Scree Highland Tors (pale Armorican quartzite #7c8480..#a4aaa4 on high peaks)
 * - Merged V10 `aTrail` + baked Finistère `mask.g` trails
 * - Distance-faded Franco-Belgian dip-pen cross-hatching on shaded steep cliffs & ridges
 * - Rain-slick Fresnel wetness on coastal shingle, gated creek banks (x ∈ [-48..48]), bog margins, rock & mud trails
 */
export function createBretonTerrainMaterial(): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: new THREE.Color('#ffffff'),
    gradientMap: createToonGradientTexture(),
    fog: true,
  });

  mat.customProgramCacheKey = () => 'bd-breton-terrain-v11';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldMaskTex = { value: getWorldMaskDataTexture() };
    shader.uniforms.uWorldOrigin = { value: new THREE.Vector2(WORLD_MIN_X, WORLD_MIN_Z) };
    shader.uniforms.uWorldSize = { value: new THREE.Vector2(WORLD_SIZE_X, WORLD_SIZE_Z) };
    shader.uniforms.uYeunWaterY = { value: YEUN_WATER_LEVEL };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `
        #include <common>
        attribute float aTrail;
        varying vec3 vBdWorldPos;
        varying vec3 vBdWorldNormal;
        varying float vBdTrail;
        `
      )
      .replace(
        '#include <project_vertex>',
        `
        #include <project_vertex>
        vec4 bdWp = modelMatrix * vec4( transformed, 1.0 );
        vBdWorldPos = bdWp.xyz;
        vBdWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        vBdTrail = aTrail;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `
        #include <common>
        uniform sampler2D uWorldMaskTex;
        uniform vec2 uWorldOrigin;
        uniform vec2 uWorldSize;
        uniform float uYeunWaterY;

        varying vec3 vBdWorldPos;
        varying vec3 vBdWorldNormal;
        varying float vBdTrail;

        float bdHash21( vec2 p ) {
          p = fract( p * vec2( 127.1, 311.7 ) );
          p += dot( p, p + 45.32 );
          return fract( p.x * p.y );
        }

        float bdNoise2D( vec2 p ) {
          vec2 i = floor( p );
          vec2 f = fract( p );
          vec2 u = f * f * ( 3.0 - 2.0 * f );
          return mix(
            mix( bdHash21( i ), bdHash21( i + vec2( 1.0, 0.0 ) ), u.x ),
            mix( bdHash21( i + vec2( 0.0, 1.0 ) ), bdHash21( i + vec2( 1.0, 1.0 ) ), u.x ),
            u.y
          );
        }

        float bdFbm( vec2 p ) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2( 0.80, -0.60, 0.60, 0.80 );
          for ( int i = 0; i < 4; i++ ) {
            v += a * bdNoise2D( p );
            p = rot * p * 2.06 + vec2( 11.3, 5.7 );
            a *= 0.5;
          }
          return v;
        }

        // Organic angular rock cleavage fissure network (non-repeating, multi-angle!)
        float bdRockCleavage( vec2 p ) {
          float nA = bdFbm( p * 0.42 );
          float nB = bdFbm( p * 0.88 + vec2( nA * 2.6, -nA * 1.9 ) );
          float crackA = 1.0 - smoothstep( 0.0, 0.095, abs( nA - 0.50 ) );
          float crackB = 1.0 - smoothstep( 0.0, 0.075, abs( nB - 0.50 ) );
          return clamp( max( crackA * 0.85, crackB * 0.62 ), 0.0, 1.0 );
        }

        // Soft anti-moiré dip-pen line pattern for Franco-Belgian cliff cross-hatching
        float bdPenLine( float coord, float width ) {
          float f = abs( fract( coord ) - 0.5 );
          return 1.0 - smoothstep( 0.0, width, f );
        }

        vec3 bdSrgbToLinear( vec3 c ) {
          return pow( max( c, vec3( 0.0 ) ), vec3( 2.2 ) );
        }
        `
      )
      .replace(
        '#include <map_fragment>',
        `
        vec3 wp = vBdWorldPos;
        vec3 wn = normalize( vBdWorldNormal );
        float slopeY = clamp( wn.y, 0.0, 1.0 );
        float bdCamDist = length( vViewPosition );
        float bdDetailFade = 1.0 - smoothstep( 110.0, 320.0, bdCamDist );

        // Sample baked 512x512 RGBA mask (flipY=false row-major: iz=0 is WORLD_MIN_Z)
        vec2 maskUv = clamp( ( wp.xz - uWorldOrigin ) / uWorldSize, 0.0, 1.0 );
        vec4 bdMask = texture2D( uWorldMaskTex, maskUv );
        float bdBiome = bdMask.r;
        float bdMaskTrail = bdMask.g;
        float bdBogRaw = bdMask.b;
        float bdCliffMaskVal = clamp( ( bdMask.a - 128.0 / 255.0 ) * ( 255.0 / 127.0 ), 0.0, 1.0 );

        // Multi-scale world-space painterly gouache & turf fields
        float macroField = bdFbm( wp.xz * 0.085 );
        float broadRegion = bdFbm( wp.xz * 0.022 + vec2( -5.4, 9.1 ) );
        float midBrush = bdFbm( vec2( wp.x * 0.34 + wp.z * 0.14, -wp.x * 0.12 + wp.z * 0.40 ) );
        float fineStroke = mix( 0.5, bdNoise2D( vec2( wp.x * 1.9 + midBrush * 1.6, wp.z * 2.4 - midBrush * 1.2 ) ), bdDetailFade );
        float microGrit = mix( 0.5, bdNoise2D( wp.xz * 5.2 ), bdDetailFade );

        // Inland-to-coast factor (0.0 salt-lashed shore -> 1.0 sheltered moorlands/highlands)
        float inlandFactor = smoothstep( 32.0, 56.0, wp.z );

        // Core cove bounds (used to keep V10 cove shingle & creek mud tightly scoped!)
        float bdCoveMask = smoothstep( -52.0, -40.0, wp.x )
          * ( 1.0 - smoothstep( 40.0, 52.0, wp.x ) )
          * ( 1.0 - smoothstep( 24.0, 34.0, wp.z ) );
        float bdCreekGateX = smoothstep( -48.0, -36.0, wp.x )
          * ( 1.0 - smoothstep( 36.0, 48.0, wp.x ) );

        // Biome 3: Heather & Gorse Landes (olive-moss peat, mauve heather, dark-ochre gorse patches)
        vec3 colPeat = mix( vec3( 0.275, 0.308, 0.218 ), vec3( 0.258, 0.318, 0.205 ), inlandFactor );
        vec3 colDarkMoss = mix( vec3( 0.215, 0.256, 0.178 ), vec3( 0.205, 0.272, 0.168 ), inlandFactor );
        vec3 colDrySedge = mix( vec3( 0.360, 0.366, 0.264 ), vec3( 0.382, 0.370, 0.248 ), inlandFactor );
        vec3 colHeather = mix( vec3( 0.355, 0.276, 0.318 ), vec3( 0.405, 0.292, 0.348 ), inlandFactor );
        vec3 colGorse = vec3( 0.425, 0.365, 0.178 );
        vec3 colLichen = vec3( 0.382, 0.412, 0.344 );

        vec3 moorCol = mix( colDarkMoss, colPeat, smoothstep( 0.24, 0.72, macroField ) );
        moorCol = mix( moorCol, colDrySedge, smoothstep( 0.48, 0.84, midBrush * 0.65 + broadRegion * 0.35 ) * 0.56 );

        float heatherPatch = bdFbm( wp.xz * 0.11 + vec2( 19.4, -7.2 ) );
        float heatherMask = smoothstep( 0.55 - inlandFactor * 0.06, 0.74, heatherPatch ) * smoothstep( 2.0, 3.8, wp.y );
        moorCol = mix( moorCol, colHeather, heatherMask * ( 0.68 + inlandFactor * 0.12 ) );

        // Subtle dark-ochre gorse drifts along windswept landes slopes
        float gorsePatch = bdFbm( wp.xz * 0.095 + vec2( -14.8, 22.3 ) );
        float gorseSlope = smoothstep( 0.66, 0.82, slopeY ) * ( 1.0 - smoothstep( 0.90, 0.98, slopeY ) );
        float gorseMask = smoothstep( 0.56, 0.75, gorsePatch ) * gorseSlope * smoothstep( 5.0, 14.0, wp.y );
        moorCol = mix( moorCol, colGorse, gorseMask * 0.52 );

        // Rich dark mossy creek-bed earth along Ruisseau de Ker-Ys — strictly gated to x ∈ [-48, +48]!
        float creekZ = 73.2 + sin( ( wp.x + 4.0 ) * 0.085 ) * 3.2;
        float creekBankDist = abs( wp.z - creekZ );
        float creekBankMask = ( 1.0 - smoothstep( 2.4, 6.2, creekBankDist ) ) * inlandFactor * bdCreekGateX;
        moorCol = mix( moorCol, vec3( 0.175, 0.215, 0.165 ), creekBankMask * 0.58 );

        moorCol *= ( 0.89 + fineStroke * 0.18 + ( microGrit - 0.5 ) * 0.08 );

        // Biome 4: Yeun Elez Dark Peat Bog (wet chocolate-black peat & mossy sedge around YEUN_WATER_LEVEL)
        float bdBogZone = smoothstep( 0.20, 0.60, bdBogRaw )
          * ( 1.0 - smoothstep( uYeunWaterY + 2.4, uYeunWaterY + 6.2, wp.y ) );
        float bdBogDeep = smoothstep( 0.42, 0.78, bdBogRaw + ( macroField - 0.5 ) * 0.18 );
        vec3 colBogSedge = vec3( 0.165, 0.208, 0.138 );
        vec3 colBogPeat = mix( vec3( 0.118, 0.100, 0.088 ), vec3( 0.182, 0.152, 0.128 ), smoothstep( 0.30, 0.78, midBrush ) );
        vec3 bogCol = mix( colBogSedge, colBogPeat, bdBogDeep );
        bogCol *= ( 0.88 + fineStroke * 0.18 );
        vec3 surfaceCol = mix( moorCol, bogCol, bdBogZone * 0.92 );

        // Biome 5: Quartz / Scree Highland Tors (pale weathered Armorican quartzite on Monts d'Arrée peaks)
        float bdHighlandBiome = smoothstep( 0.60, 0.84, bdBiome ) * smoothstep( 44.0, 56.0, wp.y );
        float quartzCleav = bdRockCleavage( wp.xz * 0.52 + vec2( wp.y * 0.15, -wp.y * 0.11 ) );
        vec3 colQuartzDark = vec3( 0.486, 0.518, 0.502 ); // #7c8480
        vec3 colQuartzMid = vec3( 0.562, 0.588, 0.566 );
        vec3 colQuartzPale = vec3( 0.643, 0.667, 0.643 ); // #a4aaa4
        vec3 colHighLichen = vec3( 0.455, 0.490, 0.420 );
        vec3 quartzCol = mix( colQuartzDark, colQuartzMid, smoothstep( 0.25, 0.68, midBrush * 0.65 + macroField * 0.35 ) );
        quartzCol = mix( quartzCol, colQuartzPale, smoothstep( 0.62, 0.88, macroField ) * 0.72 );
        quartzCol = mix( quartzCol, colHighLichen, smoothstep( 0.58, 0.86, broadRegion ) * smoothstep( 0.72, 0.92, slopeY ) * 0.36 );
        quartzCol *= ( 0.92 + ( microGrit - 0.5 ) * 0.12 );
        quartzCol *= ( 1.0 - quartzCleav * 0.36 );

        float quartzScreeMask = bdHighlandBiome * clamp(
          0.32 + smoothstep( 58.0, 84.0, wp.y ) * 0.48 + ( 1.0 - smoothstep( 0.72, 0.94, slopeY ) ) * 0.45,
          0.0,
          1.0
        );
        surfaceCol = mix( surfaceCol, quartzCol, quartzScreeMask * ( 0.72 + 0.24 * smoothstep( 0.32, 0.78, midBrush ) ) );

        // Beaten-earth lanes & baked Finistère trails (merge V10 aTrail + mask.g seamlessly!)
        vec3 colMud = mix( vec3( 0.310, 0.270, 0.224 ), vec3( 0.345, 0.292, 0.232 ), inlandFactor );
        vec3 colPathGrit = mix( vec3( 0.396, 0.382, 0.345 ), colQuartzMid * 0.92, bdHighlandBiome * 0.72 );
        vec3 trailCol = mix( colMud, colPathGrit, smoothstep( 0.40, 0.78, midBrush * 0.68 + microGrit * 0.32 ) );
        float trailNoise = 0.78 + 0.32 * bdNoise2D( wp.xz * 0.85 );
        float bdMergedTrail = clamp( max( vBdTrail, bdMaskTrail ), 0.0, 1.0 );
        float trailMask = clamp( bdMergedTrail * trailNoise, 0.0, 1.0 ) * smoothstep( 0.58, 0.78, slopeY );
        surfaceCol = mix( surfaceCol, trailCol, trailMask * 0.88 );

        // Biome 1: Wet Sand / Shingle / Kelp (low elevation y < 2.4 near ocean mask.r < 0.35 or inside V10 cove)
        vec3 colWetSlate = vec3( 0.192, 0.218, 0.224 );
        vec3 colShingle = vec3( 0.322, 0.338, 0.310 );
        vec3 colKelp = vec3( 0.135, 0.165, 0.118 );
        float pebblePat = bdNoise2D( wp.xz * 3.9 ) * 0.6 + microGrit * 0.4;
        vec3 shoreCol = mix( colWetSlate, colShingle, smoothstep( 0.35, 0.82, pebblePat ) * smoothstep( 0.0, 1.6, wp.y ) );
        float kelpBand = smoothstep( 0.12, 0.55, wp.y ) * ( 1.0 - smoothstep( 0.85, 1.55, wp.y ) ) * smoothstep( 0.48, 0.78, midBrush );
        shoreCol = mix( shoreCol, colKelp, kelpBand * 0.62 );
        float bdMaskCoastZone = 1.0 - smoothstep( 0.22, 0.40, bdBiome );
        float bdCoastZone = clamp( max( bdCoveMask, bdMaskCoastZone ), 0.0, 1.0 );
        float shoreMask = ( 1.0 - smoothstep( 0.95, 2.35, wp.y + ( midBrush - 0.5 ) * 0.55 ) ) * bdCoastZone;
        surfaceCol = mix( surfaceCol, shoreCol, shoreMask );

        // Biome 2: Coastal Cliff Granite (organic angular cleavage & vertical rain streaks — zero horizontal striping!)
        vec2 cliffUv = abs( wn.x ) > abs( wn.z ) ? wp.zy : wp.xy;
        float facetVal = bdFbm( cliffUv * 0.32 + vec2( wp.y * 0.14, -wp.x * 0.09 ) );
        float cleavage = bdRockCleavage( cliffUv * 0.65 );
        float rainStreak = bdNoise2D( vec2( cliffUv.x * 2.1, cliffUv.y * 0.18 ) );

        vec3 colCliffDark = mix( vec3( 0.216, 0.248, 0.268 ), vec3( 0.235, 0.258, 0.242 ), inlandFactor );
        vec3 colCliffMid = mix( vec3( 0.314, 0.348, 0.364 ), vec3( 0.335, 0.352, 0.332 ), inlandFactor );
        vec3 colCliffLit = vec3( 0.415, 0.445, 0.448 );

        vec3 cliffCol = mix( colCliffDark, colCliffMid, smoothstep( 0.24, 0.66, facetVal ) );
        cliffCol = mix( cliffCol, colCliffLit, smoothstep( 0.64, 0.88, facetVal ) * 0.62 );
        cliffCol = mix( cliffCol, colLichen, smoothstep( 0.56, 0.84, macroField ) * smoothstep( 2.6, 7.5, wp.y ) * ( 0.46 + inlandFactor * 0.20 ) );
        cliffCol = mix( cliffCol, quartzCol, bdHighlandBiome * 0.78 );
        cliffCol *= ( 0.86 + rainStreak * 0.18 );
        cliffCol *= ( 1.0 - cleavage * 0.42 );

        float slopeCliffMask = 1.0 - smoothstep( 0.52, 0.76, slopeY );
        float highRock = smoothstep( 7.2, 11.5, wp.y ) * ( 1.0 - smoothstep( 0.74, 0.92, slopeY ) ) * bdCoveMask;
        float bdRockWeight = clamp( max( max( slopeCliffMask, bdCliffMaskVal * 0.92 ), highRock ), 0.0, 1.0 );
        surfaceCol = mix( surfaceCol, cliffCol, bdRockWeight );

        // Distance-faded painterly dip-pen hatch tufts tucked organically inside shadowed rock crevices (zero grid/chain-link!)
        float bdHatchFade = 1.0 - smoothstep( 22.0, 72.0, bdCamDist );
        if ( bdHatchFade > 0.01 && ( bdRockWeight > 0.12 || quartzScreeMask > 0.35 ) ) {
          float sunShade = 1.0 - clamp( dot( wn, normalize( vec3( -0.45, 0.78, 0.42 ) ) ), 0.0, 1.0 );
          float hCluster = smoothstep( 0.48, 0.76, bdFbm( cliffUv * 0.22 + vec2( 3.7, -2.1 ) ) );
          float hBreakA = smoothstep( 0.38, 0.74, bdNoise2D( cliffUv * 0.58 + vec2( 12.3, 4.9 ) ) );
          float hWarp = bdFbm( cliffUv * 0.34 ) * 2.4;
          float hCoordA = ( cliffUv.x * 0.85 + cliffUv.y * 0.55 ) * 0.92 + hWarp;
          float hCoordB = ( cliffUv.x * 0.55 - cliffUv.y * 0.95 ) * 0.88 - hWarp * 0.75;
          float hStrokeA = bdPenLine( hCoordA, 0.10 ) * hBreakA * smoothstep( 0.42, 0.78, sunShade );
          float hStrokeB = bdPenLine( hCoordB, 0.09 ) * smoothstep( 0.66, 0.88, sunShade ) * smoothstep( 0.22, 0.65, cleavage );
          float hatchMask = max( bdRockWeight * 0.85, quartzScreeMask * 0.35 ) * hCluster * bdHatchFade;
          float inkAmt = clamp( ( hStrokeA * 0.52 + hStrokeB * 0.42 ) * hatchMask, 0.0, 0.26 );
          surfaceCol = mix( surfaceCol, vec3( 0.075, 0.092, 0.102 ), inkAmt );
        }

        // Subtle warm-cool atmospheric elevation & biome depth gradient
        vec3 elevTint = mix(
          vec3( 0.95, 0.99, 1.03 ),
          vec3( 1.03, 1.01, 0.96 ),
          clamp( smoothstep( 0.5, 9.0, wp.y ) + inlandFactor * 0.25 + bdHighlandBiome * 0.18, 0.0, 1.0 )
        );
        surfaceCol *= elevTint;

        diffuseColor.rgb *= bdSrgbToLinear( surfaceCol );
        `
      )
      .replace(
        '#include <dithering_fragment>',
        `
        // Rain-slick wet specular sheen on tidal shingle, gated creek banks (x ∈ [-48..48]), bog margins, cliff rock & mud trails
        float wetCoast = ( 1.0 - smoothstep( 0.3, 1.8, vBdWorldPos.y ) ) * bdCoastZone;
        float creekZ2 = 73.2 + sin( ( vBdWorldPos.x + 4.0 ) * 0.085 ) * 3.2;
        float wetCreek = ( 1.0 - smoothstep( 2.2, 5.2, abs( vBdWorldPos.z - creekZ2 ) ) )
          * ( 1.0 - smoothstep( 6.6, 7.5, vBdWorldPos.y ) )
          * bdCreekGateX;
        float wetBog = bdBogZone * ( 1.0 - smoothstep( uYeunWaterY + 0.2, uYeunWaterY + 2.2, vBdWorldPos.y ) ) * 0.85;
        float wetRock = bdRockWeight * 0.42;
        float wetMud = clamp( max( vBdTrail, bdMaskTrail ), 0.0, 1.0 ) * 0.30;
        vec3 wetV = normalize( vViewPosition );
        vec3 wetN = normalize( normal );
        float wetFresnel = pow( 1.0 - clamp( dot( wetN, wetV ), 0.0, 1.0 ), 3.0 );
        gl_FragColor.rgb += vec3( 0.13, 0.16, 0.17 ) * wetFresnel * clamp( wetCoast + wetCreek * 0.85 + wetBog + wetRock + wetMud, 0.0, 1.0 ) * 0.62;
        #include <dithering_fragment>
        `
      );
  };

  return mat;
}

function resolveBdTexture(
  kind: BdTextureKind | undefined,
  hatchFallback: boolean,
  repeat: number | [number, number]
): THREE.Texture | null {
  const effectiveKind: BdTextureKind = kind ?? (hatchFallback ? 'hatch' : 'none');
  switch (effectiveKind) {
    case 'granite':
      return createGraniteRockTexture(repeat);
    case 'masonry':
      return createMasonryTexture(repeat);
    case 'wood':
      return createWeatheredWoodTexture(repeat);
    case 'terrain':
      return createTerrainSplatTexture(repeat);
    case 'hatch':
      return createCrosshatchTexture(repeat);
    case 'none':
    default:
      return null;
  }
}

/**
 * Creates a Franco-Belgian dark-fantasy cel-shaded MeshToonMaterial using the grim 4-band
 * gouache ramp, optional painterly procedural texture, and subtle Fresnel rain-sheen rim light.
 */
export function createBdToonMaterial(
  color: string | number,
  options?: BdToonMaterialOptions
): THREE.MeshToonMaterial {
  const gradientMap = createToonGradientTexture();
  const repeat = options?.textureRepeat ?? options?.hatchRepeat ?? 2;
  const tex = resolveBdTexture(options?.textureKind, options?.hatch ?? false, repeat);
  const defaultBump =
    options?.textureKind === 'granite' || options?.textureKind === 'masonry'
      ? 0.06
      : options?.textureKind === 'wood'
      ? 0.048
      : options?.textureKind === 'terrain'
      ? 0.04
      : tex
      ? 0.03
      : 0;

  const matParams: THREE.MeshToonMaterialParameters = {
    color: new THREE.Color(color),
    gradientMap,
    emissive:
      options?.emissive !== undefined ? new THREE.Color(options.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: options?.emissiveIntensity ?? (options?.emissive ? 1.0 : 0),
    side: options?.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    vertexColors: options?.vertexColors ?? false,
    transparent: options?.transparent ?? false,
    opacity: options?.opacity ?? 1,
    fog: true,
  };
  if (tex) {
    matParams.map = tex;
    matParams.bumpMap = tex;
    matParams.bumpScale = options?.bumpScale ?? defaultBump;
  }

  const mat = new THREE.MeshToonMaterial(matParams);

  if (options?.rimColor !== undefined) {
    const rimCol = new THREE.Color(options.rimColor);
    const rimStrength = options.rimStrength ?? 0.16;
    const rimPower = options.rimPower ?? 3.0;

    mat.customProgramCacheKey = () => 'bd-toon-rim-v3';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uBdRimColor = { value: rimCol };
      shader.uniforms.uBdRimStrength = { value: rimStrength };
      shader.uniforms.uBdRimPower = { value: rimPower };

      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main() {',
          `
          uniform vec3 uBdRimColor;
          uniform float uBdRimStrength;
          uniform float uBdRimPower;
          void main() {
          `
        )
        .replace(
          '#include <dithering_fragment>',
          `
          vec3 bdRimView = normalize( vViewPosition );
          vec3 bdRimNorm = normalize( normal );
          float bdRimNdv = clamp( dot( bdRimNorm, bdRimView ), 0.0, 1.0 );
          float bdRimFactor = smoothstep( 0.34, 0.82, pow( 1.0 - bdRimNdv, uBdRimPower ) );
          gl_FragColor.rgb += uBdRimColor * bdRimFactor * uBdRimStrength;
          #include <dithering_fragment>
          `
        );
    };
  }

  return mat;
}

/**
 * Fine charcoal pen-ink inverted-hull outline material (BackSide).
 */
export function createInkOutlineMaterial(thicknessColor = '#0b0f11'): THREE.MeshBasicMaterial {
  const existing = cachedOutlineMaterials.get(thicknessColor);
  if (existing) return existing;

  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(thicknessColor),
    side: THREE.BackSide,
    fog: true,
  });
  cachedOutlineMaterials.set(thicknessColor, mat);
  return mat;
}

/**
 * Next-Level Turbulent Atlantic Storm Ocean ShaderMaterial (V5):
 * Directly evokes cove-boat.jpeg & Gemini_Generated_Gif.gif:
 * - Preserves EXACT `getWaveHeight(x, z, uTime)` vertex displacement sync for boat buoyancy!
 * - Multi-layer Atlantic depth: brooding dark troughs (#0d1e25) -> swirling slate-emerald mid-water (#1b3b44)
 *   -> luminous translucent backlit sea-green wave crests (#36656c where sky penetrates thin curling water!)
 * - Crisp swirling hand-inked lacy whitewater foam webs (#cad6d4) + fine ink trough cross-hatching
 * - Cold silver-gold storm-break specular glints shimmering across choppy high-frequency water facets
 * - Dynamic pulsing roaring white surf bands slamming around coastlines & sea stacks!
 */
export function createBretonSeaShaderMaterial(): THREE.ShaderMaterial {
  const stackVecs = SEA_STACKS.slice(0, 10).map(
    (s) => new THREE.Vector3(s.x, s.z, s.radius)
  );
  while (stackVecs.length < 10) {
    stackVecs.push(new THREE.Vector3(9999, 9999, 0.1));
  }

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uLightning: { value: 0 },
      uSquall: { value: 0 },
      uStormBreak: { value: 0 },
      uDeepColor: { value: new THREE.Color('#0e1f26') },
      uMidColor: { value: new THREE.Color('#1a3841') },
      uBacklitCrestColor: { value: new THREE.Color('#2f5a62') },
      uFoamColor: { value: new THREE.Color('#c8d4d2') },
      uSunReflectColor: { value: new THREE.Color('#8ea2a4') },
      uInkColor: { value: new THREE.Color('#071014') },
      uFogColor: { value: new THREE.Color('#4a575c') },
      uFogNear: { value: 48.0 },
      uFogFar: { value: 440.0 },
      uLightDir: { value: new THREE.Vector3(-0.36, 0.78, 0.48).normalize() },
      uCloudBreakDir: { value: new THREE.Vector3(0.42, 0.22, -0.88).normalize() },
      uSeaStacks: { value: stackVecs },
      uWorldMaskTex: { value: getWorldMaskDataTexture() },
      uWorldOrigin: { value: new THREE.Vector2(WORLD_MIN_X, WORLD_MIN_Z) },
      uWorldSize: { value: new THREE.Vector2(WORLD_SIZE_X, WORLD_SIZE_Z) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;

      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying float vWaveH;
      varying float vFogDepth;

      float calcWaveHeight(float x, float z, float t) {
        float w1 = sin(x * 0.18 + z * 0.24 + t * 1.65) * 0.28;
        float w2 = cos(x * 0.31 - z * 0.19 + t * 2.2) * 0.14;
        float w3 = sin((x - z) * 0.12 - t * 1.1) * 0.18;
        return w1 + w2 + w3;
      }

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float x = worldPos.x;
        float z = worldPos.z;

        float h = calcWaveHeight(x, z, uTime);
        worldPos.y += h;

        float dhdx =
          cos(x * 0.18 + z * 0.24 + uTime * 1.65) * (0.28 * 0.18) -
          sin(x * 0.31 - z * 0.19 + uTime * 2.2) * (0.14 * 0.31) +
          cos((x - z) * 0.12 - uTime * 1.1) * (0.18 * 0.12);

        float dhdz =
          cos(x * 0.18 + z * 0.24 + uTime * 1.65) * (0.28 * 0.24) +
          sin(x * 0.31 - z * 0.19 + uTime * 2.2) * (0.14 * 0.19) -
          cos((x - z) * 0.12 - uTime * 1.1) * (0.18 * 0.12);

        vNormalW = normalize(vec3(-dhdx, 1.0, -dhdz));
        vWorldPos = worldPos.xyz;
        vWaveH = h;

        vec4 mvPosition = viewMatrix * worldPos;
        vFogDepth = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uLightning;
      uniform float uSquall;
      uniform float uStormBreak;
      uniform vec3 uDeepColor;
      uniform vec3 uMidColor;
      uniform vec3 uBacklitCrestColor;
      uniform vec3 uFoamColor;
      uniform vec3 uSunReflectColor;
      uniform vec3 uInkColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform vec3 uLightDir;
      uniform vec3 uCloudBreakDir;
      uniform vec3 uSeaStacks[10];
      uniform sampler2D uWorldMaskTex;
      uniform vec2 uWorldOrigin;
      uniform vec2 uWorldSize;

      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying float vWaveH;
      varying float vFogDepth;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.55;
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p = p * 2.07 + vec2(13.1, 7.7);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec2 chopUv = vWorldPos.xz * 0.78 + vec2(uTime * 0.62, uTime * 0.36);
        float c0 = vnoise(chopUv);
        float cx = vnoise(chopUv + vec2(0.24, 0.0));
        float cz = vnoise(chopUv + vec2(0.0, 0.24));
        vec2 chopUv2 = vWorldPos.xz * 1.95 - vec2(uTime * 0.48, -uTime * 0.68);
        float c2x = vnoise(chopUv2 + vec2(0.18, 0.0)) - vnoise(chopUv2);
        float c2z = vnoise(chopUv2 + vec2(0.0, 0.18)) - vnoise(chopUv2);

        float seaDistFade = 1.0 - smoothstep(65.0, 260.0, vFogDepth);
        float specDistFade = 1.0 - smoothstep(75.0, 270.0, vFogDepth);
        float chopScale = (1.0 + uSquall * 0.32 - uStormBreak * 0.16) * (0.45 + 0.55 * seaDistFade);
        vec3 baseNormalW = mix(vec3(0.0, 1.0, 0.0), vNormalW, 0.25 + 0.75 * seaDistFade);
        vec3 N = normalize(baseNormalW + vec3((cx - c0) * 0.56 + c2x * 0.34, 0.0, (cz - c0) * 0.56 + c2z * 0.34) * chopScale);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uLightDir);
        vec3 breakD = normalize(uCloudBreakDir);

        float ndl = clamp(dot(N, L), 0.0, 1.0);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);

        vec2 windUv = vec2(vWorldPos.x * 0.24 + vWorldPos.z * 0.08, -vWorldPos.x * 0.08 + vWorldPos.z * 0.32);
        vec2 warp = vec2(
          fbm(windUv + vec2(uTime * 0.24, -uTime * 0.15)),
          fbm(windUv + vec2(-uTime * 0.19 + 4.3, uTime * 0.25 + 1.9))
        );
        float swirlA = fbm(windUv * 1.9 + (warp - 0.5) * 2.2 + vec2(uTime * 0.25, uTime * 0.12));
        float swirlB = fbm(windUv * 3.5 - (warp - 0.5) * 1.7 + vec2(-uTime * 0.30, uTime * 0.19));
        float fineSpray = vnoise(vWorldPos.xz * 1.55 - vec2(uTime * 0.55, -uTime * 0.36));

        // Multi-directional macro patches break up linear sine swells into organic rolling Atlantic whitecaps
        float macroChop = fbm(vWorldPos.xz * 0.042 + vec2(uTime * 0.035, -uTime * 0.028));
        float midBreak = fbm(vWorldPos.xz * 0.135 - vec2(uTime * 0.06, uTime * 0.045) + (warp - 0.5) * 1.4);
        float wavePatch = smoothstep(0.26, 0.76, macroChop * 0.58 + midBreak * 0.42);
        float brokenWaveH = vWaveH * mix(0.28, 1.0, wavePatch) * (0.20 + 0.80 * seaDistFade);

        float depthBand = brokenWaveH * 1.35 + ndl * 0.38 + (swirlA - 0.5) * 0.44 + (macroChop - 0.5) * 0.24;
        vec3 deepDyn = mix(uDeepColor, uDeepColor * 0.72, uSquall);
        vec3 midDyn = mix(uMidColor, uMidColor * 1.15, uStormBreak * 0.55);
        vec3 waterCol = mix(deepDyn, midDyn, smoothstep(0.06, 0.42, depthBand));

        float crestTranslucency = smoothstep(0.14, 0.48, brokenWaveH + (swirlA - 0.5) * 0.28);
        waterCol = mix(waterCol, uBacklitCrestColor * (1.0 + uStormBreak * 0.22), clamp(crestTranslucency * 0.78 + smoothstep(0.50, 0.74, depthBand) * 0.45, 0.0, 1.0) * (0.35 + 0.65 * seaDistFade));

        float brushBreak = smoothstep(0.24, 0.68, fbm(vWorldPos.xz * 0.48 + vec2(uTime * 0.16, -uTime * 0.12) + warp * 1.15));

        float troughMask = (1.0 - smoothstep(-0.24, 0.05, brokenWaveH)) * seaDistFade;
        float hatchFade = 1.0 - smoothstep(45.0, 165.0, vFogDepth);
        float hatchPhaseA = fract((vWorldPos.x * 1.55 + vWorldPos.z * 1.25) * 2.3 + sin(vWorldPos.z * 0.5 + uTime * 1.4) * 0.9);
        float hatchPhaseB = fract((vWorldPos.x * 1.1 - vWorldPos.z * 1.65) * 2.1 - cos(vWorldPos.x * 0.45 + uTime) * 0.7);
        float hatchA = smoothstep(0.76, 0.86, hatchPhaseA) * (1.0 - smoothstep(0.90, 0.98, hatchPhaseA));
        float hatchB = smoothstep(0.80, 0.89, hatchPhaseB) * (1.0 - smoothstep(0.92, 0.99, hatchPhaseB));
        float troughInk = clamp(hatchA * 0.72 + hatchB * 0.52 * (1.0 - smoothstep(-0.30, -0.08, vWaveH)), 0.0, 1.0);
        waterCol = mix(waterCol, uInkColor, troughMask * troughInk * 0.54 * (0.65 + 0.35 * brushBreak) * hatchFade);

        float ridgeA = 1.0 - abs(swirlA * 2.0 - 1.0);
        float ridgeB = 1.0 - abs(swirlB * 2.0 - 1.0);
        float webMask = smoothstep(-0.04, 0.28, brokenWaveH + (fineSpray - 0.5) * 0.22) * (0.28 + 0.72 * seaDistFade);
        float primaryWeb = pow(ridgeA, mix(22.0, 18.0, uSquall)) * webMask;
        float secondaryLace = pow(ridgeB, 26.0) * smoothstep(0.06, 0.32, brokenWaveH) * smoothstep(0.32, 0.64, fineSpray);
        float webAdj = max(primaryWeb, secondaryLace * 0.90) + uSquall * 0.06 * seaDistFade;
        float veinHalo = smoothstep(0.42, 0.64, webAdj) * (0.25 + 0.75 * seaDistFade);
        float veinCore = smoothstep(0.62, 0.80, webAdj) * (0.20 + 0.80 * seaDistFade);
        float veinInk = smoothstep(0.32, 0.44, webAdj) * (1.0 - smoothstep(0.46, 0.58, webAdj)) * brushBreak * hatchFade;

        float crestAdj = brokenWaveH + (swirlA - 0.5) * 0.34 + (fineSpray - 0.5) * 0.16 + (midBreak - 0.5) * 0.18 + uSquall * 0.05;
        float crestHalo = smoothstep(0.36, 0.52, crestAdj) * (0.20 + 0.80 * seaDistFade);
        float crestCore = smoothstep(0.47, 0.64, crestAdj) * (0.15 + 0.85 * seaDistFade);
        float crestInk = smoothstep(0.28, 0.37, crestAdj) * (1.0 - smoothstep(0.39, 0.48, crestAdj)) * brushBreak * hatchFade;

        float rockHalo = 0.0;
        float rockCore = 0.0;
        float rockInk = 0.0;
        for (int i = 0; i < 10; i++) {
          vec3 st = uSeaStacks[i];
          float d = length(vWorldPos.xz - st.xy) - st.z;
          float outerReach = i >= 6 ? 6.8 : 4.5;
          if (d < outerReach) {
            float surge = 0.5 + 0.5 * sin(uTime * 1.8 + float(i) * 1.9);
            float ringWave1 = sin(d * 4.2 - uTime * 3.4 + swirlA * 6.2);
            float ringWave2 = sin(d * 7.6 - uTime * 4.6 + swirlB * 5.4);
            float ring1 = smoothstep(0.36, 0.72, ringWave1);
            float ring2 = smoothstep(0.52, 0.86, ringWave2);
            float collar = (1.0 - smoothstep(0.05, i >= 6 ? 2.2 : 1.35, d - surge * 0.45))
              + ring1 * (1.0 - smoothstep(0.3, outerReach - 0.4, d)) * 0.84
              + ring2 * (1.0 - smoothstep(0.2, outerReach * 0.68, d)) * 0.55;
            rockHalo = max(rockHalo, smoothstep(0.38, 0.60, collar));
            rockCore = max(rockCore, smoothstep(0.56, 0.76, collar));
            rockInk = max(rockInk, smoothstep(0.30, 0.40, collar) * (1.0 - smoothstep(0.43, 0.55, collar)) * brushBreak * hatchFade);
          }
        }

        // Gate V10 cove shoreline surf strictly to x ∈ [-48, 46] && z ∈ [-48, 30] so no false bands stain open sea!
        float coveMask = smoothstep(-48.0, -42.0, vWorldPos.x)
          * (1.0 - smoothstep(40.0, 46.0, vWorldPos.x))
          * smoothstep(-48.0, -42.0, vWorldPos.z)
          * (1.0 - smoothstep(26.0, 30.0, vWorldPos.z));
        float beachProx = smoothstep(17.5, 22.8, vWorldPos.z)
          * smoothstep(-20.0, -14.0, vWorldPos.x)
          * (1.0 - smoothstep(3.5, 8.5, vWorldPos.x));
        float chapelShoreProx = 1.0 - smoothstep(5.8, 11.2, length(vWorldPos.xz - vec2(23.0, -19.5)));
        float menhirShoreProx = 1.0 - smoothstep(7.8, 13.0, length(vWorldPos.xz - vec2(-24.0, 6.8)));
        float cliffProx = (1.0 - smoothstep(-34.0, -25.5, vWorldPos.x)) + smoothstep(27.0, 36.0, vWorldPos.x);
        float coveShoreProx = clamp(beachProx + chapelShoreProx + menhirShoreProx + cliffProx * 0.72, 0.0, 1.0) * coveMask;

        // Organic Finistère coastal headland surf around Pen-Hir cliffs & East Cove via baked mask.r
        vec2 maskUv = (vWorldPos.xz - uWorldOrigin) / uWorldSize;
        float insideWorld = step(0.0, maskUv.x) * step(maskUv.x, 1.0) * step(0.0, maskUv.y) * step(maskUv.y, 1.0);
        vec4 wMask = texture2D(uWorldMaskTex, clamp(maskUv, 0.0, 1.0));
        float coastLandProx = smoothstep(0.05, 0.42, wMask.r) * insideWorld * (1.0 - coveMask);
        float outerShoreProx = clamp(coastLandProx * 0.92, 0.0, 1.0);
        float shoreProx = clamp(max(coveShoreProx, outerShoreProx), 0.0, 1.0);

        float shoreBand = sin(shoreProx * 18.0 - uTime * 3.1 + swirlA * 6.4);
        float shoreSignal = shoreProx * 0.82 + shoreBand * 0.36 * shoreProx + (fineSpray - 0.5) * 0.16 * shoreProx;
        float shoreHalo = smoothstep(0.42, 0.62, shoreSignal);
        float shoreCore = smoothstep(0.58, 0.76, shoreSignal);
        float shoreInk = smoothstep(0.34, 0.44, shoreSignal) * (1.0 - smoothstep(0.47, 0.59, shoreSignal)) * brushBreak * hatchFade;

        float totalHalo = clamp(max(max(max(crestHalo, veinHalo), rockHalo), shoreHalo), 0.0, 1.0);
        float totalCore = clamp(max(max(max(crestCore, veinCore), rockCore), shoreCore), 0.0, 1.0);
        float totalInk = clamp(max(max(max(crestInk, veinInk * 0.9), rockInk), shoreInk * 0.85), 0.0, 1.0) * (1.0 - totalCore);

        vec3 col = mix(waterCol, uInkColor, totalInk * 0.64);

        vec3 R = reflect(-V, N);
        float skyAlign = pow(max(dot(R, breakD), 0.0), mix(30.0, 20.0, uStormBreak));
        float specBreak = smoothstep(0.34, 0.78, macroChop * 0.5 + midBreak * 0.5);
        float sparkleMask = smoothstep(0.60, 0.86, fineSpray * 0.72 + midBreak * 0.28 + uStormBreak * 0.08)
          * smoothstep(0.06, 0.34, brokenWaveH + (swirlB - 0.5) * 0.24)
          * specBreak
          * specDistFade;
        float chopGlint = clamp(skyAlign * 1.4, 0.0, 1.0) * sparkleMask * (1.0 - totalCore);
        vec3 glintTint = mix(uSunReflectColor, vec3(0.92, 0.88, 0.72), uStormBreak * 0.75);
        vec3 glintCol = glintTint * (1.0 + uLightning * 0.95);
        col = mix(col, glintCol, chopGlint * (0.32 + uStormBreak * 0.22));
        col = mix(col, uBacklitCrestColor * 1.15, fresnel * 0.14 * (1.0 - totalCore));

        vec3 foamWashCol = mix(uBacklitCrestColor * 1.35, uFoamColor, 0.48);
        col = mix(col, foamWashCol * (0.94 + uLightning * 0.20), totalHalo * 0.54);
        col = mix(col, uFoamColor * (0.96 + uLightning * 0.25), totalCore * 0.90);

        float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
        vec3 fogTint = mix(uFogColor, vec3(0.48, 0.54, 0.58), uLightning * 0.35);
        col = mix(col, fogTint, fogFactor * 0.88);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.FrontSide,
  });
}

/**
 * Multi-layered organic swirling curl-noise coastal sea-mist ShaderMaterial (V5).
 */
export function createMistShaderMaterial(
  seed = 0,
  opacity = 0.24,
  color = '#7b8b8e'
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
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
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uSeed;

      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.55;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.05 + vec2(4.1, 2.3);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 centered = vUv * 2.0 - 1.0;
        float radial = 1.0 - smoothstep(0.14, 0.98, length(centered * vec2(0.92, 1.18)));

        // Organic swirling curl-warped mist billows
        vec2 baseUv = vUv * vec2(2.4, 1.7) + vec2(uTime * 0.065 + uSeed * 3.1, uSeed * 1.7);
        vec2 curl = vec2(
          fbm(baseUv + vec2(0.0, uTime * 0.04)),
          fbm(baseUv + vec2(5.3, -uTime * 0.05))
        );
        float cloud = fbm(baseUv * 1.25 + (curl - 0.5) * 1.35);
        float wisps = smoothstep(0.24, 0.80, cloud);

        float alpha = radial * wisps * uOpacity;
        if (alpha < 0.008) discard;

        vec3 col = mix(uColor * 0.86, uColor * 1.08, wisps);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Animated Highland Breton Brook ShaderMaterial (Ruisseau de Ker-Ys, V8):
 * Clear dark peat-slate mountain water (#1a3034 -> #2f4f52) flowing swiftly downhill,
 * lacy sparkling whitewater cascade ripples, silver storm-sky specular glints,
 * and soft frothy bank foam blending seamlessly into the mossy earthen creek banks!
 */
export function createCreekStreamShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uLightning: { value: 0 },
      uDeepColor: { value: new THREE.Color('#1a3034') },
      uShallowColor: { value: new THREE.Color('#2f4f52') },
      uFoamColor: { value: new THREE.Color('#cbd8d6') },
      uInkColor: { value: new THREE.Color('#0a1417') },
      uFogColor: { value: new THREE.Color('#4b585d') },
      uFogNear: { value: 24.0 },
      uFogFar: { value: 112.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      void main() {
        vUv = uv;
        vec3 p = position;
        // Subtle rushing creek surface ripple displacement
        float ripple = sin(p.x * 1.15 - uTime * 4.2 + p.z * 1.9) * 0.035
                     + cos(p.x * 2.1 - uTime * 5.8 - p.z * 2.4) * 0.02;
        p.y += ripple;
        vec4 worldPos = modelMatrix * vec4(p, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPos = viewMatrix * worldPos;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uLightning;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFoamColor;
      uniform vec3 uInkColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vFogDepth;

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

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.54;
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p = p * 2.06 + vec2(7.3, 4.1);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        // Soft edge fade along mossy earthen creek banks (strictly ascending smoothstep)
        float bankEdge = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.86, 1.0, vUv.y));
        float endFade = smoothstep(0.0, 0.06, vUv.x) * (1.0 - smoothstep(0.94, 1.0, vUv.x));
        float alpha = bankEdge * endFade;
        if (alpha < 0.02) discard;

        // Two-scale domain-warped rushing current fBM + cross-stream eddy ripples
        vec2 flowWarp = vec2(
          fbm(vec2(vUv.x * 12.0 - uTime * 1.15, vUv.y * 3.0)),
          fbm(vec2(vUv.x * 12.0 - uTime * 1.15 + 4.7, vUv.y * 3.0 - 2.3))
        );
        vec2 flowA = vec2(vUv.x * 24.0 - uTime * 2.05, vUv.y * 4.4) + (flowWarp - 0.5) * vec2(1.4, 0.9);
        vec2 flowB = vec2(vUv.x * 40.0 - uTime * 3.05, vUv.y * 7.8 + sin(vUv.x * 18.0 - uTime * 1.4) * 0.48) + (flowWarp - 0.5) * vec2(1.8, 1.3);
        float nA = fbm(flowA);
        float nB = fbm(flowB + vec2(nA * 1.45, -nA * 0.95));
        float eddy = sin(vUv.x * 38.0 - uTime * 3.8 + nA * 5.2 + sin(vUv.y * 9.5) * 1.6) * 0.5 + 0.5;
        float brushBreak = smoothstep(0.24, 0.68, fbm(vec2(vUv.x * 34.0 - uTime * 2.4, vUv.y * 10.0) + flowWarp * 1.3));

        // Center channel deeper dark peat-slate -> clearer shallow margins
        float centerDist = abs(vUv.y - 0.5) * 2.0;
        vec3 col = mix(uDeepColor, uShallowColor, smoothstep(0.15, 0.85, centerDist * 0.72 + nA * 0.36 + eddy * 0.12));

        // Multi-band painterly gouache foam & hand-inked contours (strictly ascending smoothstep() only)
        float ridge = 1.0 - abs(nB * 2.0 - 1.0);
        float rapidBand = pow(ridge, 10.0) * (1.0 - smoothstep(0.55, 0.95, centerDist)) * (0.82 + eddy * 0.32);
        float bankFoam = smoothstep(0.54, 0.88, centerDist + (nA - 0.5) * 0.38);
        float foamSignal = max(rapidBand * 1.18, bankFoam * 0.82);
        float foamHalo = smoothstep(0.38, 0.62, foamSignal);
        float foamCore = smoothstep(0.60, 0.78, foamSignal);
        float foamInk = smoothstep(0.32, 0.42, foamSignal) * (1.0 - smoothstep(0.44, 0.56, foamSignal)) * brushBreak;

        // Soft under-bridge arch shadow & tunnel occlusion beneath BRIDGES[0] (x ∈ [-6.8, -1.2])
        // Strictly ascending smoothstep() only!
        float bridgeShadowL = smoothstep(-7.6, -6.2, vWorldPos.x);
        float bridgeShadowR = 1.0 - smoothstep(-1.8, -0.4, vWorldPos.x);
        float underBridge = bridgeShadowL * bridgeShadowR;
        float deepVault = smoothstep(-7.1, -6.25, vWorldPos.x) * (1.0 - smoothstep(-1.75, -0.9, vWorldPos.x));

        // Delicate broken-stroke Franco-Belgian ink flow contour lines
        float flowPhase = fract(vUv.y * 5.6 + nA * 1.9 + eddy * 0.22);
        float flowLine = smoothstep(0.76, 0.87, flowPhase) * (1.0 - smoothstep(0.91, 0.98, flowPhase)) * brushBreak * (1.0 - foamCore);
        col = mix(col, uInkColor, clamp(foamInk * 0.56 + flowLine * 0.26, 0.0, 0.62));

        // Cold silver storm-sky glints shimmering on fast ripples (suppressed inside shadowed arch)
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0) * (1.0 - underBridge * 0.88);
        float glint = smoothstep(0.66, 0.86, nA * 0.58 + nB * 0.52) * (1.0 - foamCore) * (1.0 - underBridge * 0.92);
        col = mix(col, vec3(0.68, 0.75, 0.76) * (1.0 + uLightning * 0.8), clamp(glint * 0.30 + fresnel * 0.14, 0.0, 0.42));

        // Layered seafoam gouache halo + crisp creamy froth core (heavily muted beneath bridge vault shadow)
        vec3 seafoamWash = mix(uShallowColor * 1.28, uFoamColor, 0.52);
        col = mix(col, seafoamWash * (0.94 + uLightning * 0.18), foamHalo * 0.56 * (1.0 - underBridge * 0.82));
        col = mix(col, uFoamColor * (0.97 + uLightning * 0.22), foamCore * 0.88 * (1.0 - underBridge * 0.86));

        // Deep moody arch-tunnel shading so water disappears naturally beneath the stone vault
        col *= mix(1.0, 0.22, clamp(underBridge * 0.74 + deepVault * 0.26, 0.0, 1.0));

        // Valley fog blend
        float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
        col = mix(col, uFogColor, fogFactor * 0.88);

        gl_FragColor = vec4(col, alpha * 0.94);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Eerie Dark Mirror Peat Bog Water ShaderMaterial (Marais du Yeun Elez, V11):
 * - Still chocolate-black mirror peat water (#0e1513 -> #192825)
 * - Slow domain-warped marsh ripples & subtle translucent emerald-teal bog gas sheen
 * - Lacy brownish-grey reed foam around shallow margins & central Youdig islet (sampled from uWorldMaskTex.b)
 * - Delicate Franco-Belgian ink contour lines, dynamic uTime / uLightning / uFogColor / uFogNear / uFogFar
 */
export function createYeunBogWaterShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uLightning: { value: 0 },
      uDeepColor: { value: new THREE.Color('#0e1513') },
      uMidColor: { value: new THREE.Color('#192825') },
      uGasSheenColor: { value: new THREE.Color('#2c5249') },
      uReedFoamColor: { value: new THREE.Color('#6f6a58') },
      uInkColor: { value: new THREE.Color('#060c0a') },
      uFogColor: { value: new THREE.Color('#3b4943') },
      uFogNear: { value: 28.0 },
      uFogFar: { value: 145.0 },
      uWorldMaskTex: { value: getWorldMaskDataTexture() },
      uWorldOrigin: { value: new THREE.Vector2(WORLD_MIN_X, WORLD_MIN_Z) },
      uWorldSize: { value: new THREE.Vector2(WORLD_SIZE_X, WORLD_SIZE_Z) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float swell = sin(worldPos.x * 0.24 + uTime * 0.55 + worldPos.z * 0.19) * 0.018
                    + cos(worldPos.x * 0.37 - worldPos.z * 0.29 - uTime * 0.42) * 0.012;
        worldPos.y += swell;
        vWorldPos = worldPos.xyz;

        vec4 mvPos = viewMatrix * worldPos;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uLightning;
      uniform vec3 uDeepColor;
      uniform vec3 uMidColor;
      uniform vec3 uGasSheenColor;
      uniform vec3 uReedFoamColor;
      uniform vec3 uInkColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform sampler2D uWorldMaskTex;
      uniform vec2 uWorldOrigin;
      uniform vec2 uWorldSize;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vFogDepth;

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

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.54;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p = rot * p * 2.05 + vec2(6.3, -3.7);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec2 maskUv = clamp((vWorldPos.xz - uWorldOrigin) / uWorldSize, 0.0, 1.0);
        float bogSample = texture2D(uWorldMaskTex, maskUv).b;
        float edgeFade = smoothstep(0.0, 0.05, vUv.x) * (1.0 - smoothstep(0.95, 1.0, vUv.x))
          * smoothstep(0.0, 0.05, vUv.y) * (1.0 - smoothstep(0.95, 1.0, vUv.y));
        float basinAlpha = smoothstep(0.18, 0.48, bogSample) * edgeFade;
        if (basinAlpha < 0.015) discard;

        // Slow eerie domain-warped marsh ripples
        vec2 p = vWorldPos.xz * 0.14;
        vec2 warp = vec2(
          fbm(p + vec2(uTime * 0.045, -uTime * 0.032)),
          fbm(p + vec2(-uTime * 0.038 + 4.1, uTime * 0.041 + 2.7))
        );
        float rippleA = fbm(p * 1.9 + (warp - 0.5) * 1.8 + vec2(uTime * 0.05, uTime * 0.025));
        float rippleB = fbm(p * 3.6 - (warp - 0.5) * 1.4 + vec2(-uTime * 0.04, uTime * 0.055));
        float brushBreak = smoothstep(0.24, 0.68, fbm(vWorldPos.xz * 0.38 + warp));

        // Dark peat mirror base (#0e1513 -> #192825)
        float depthBand = smoothstep(0.28, 0.86, bogSample);
        vec3 col = mix(uMidColor, uDeepColor, depthBand * 0.82 + (rippleA - 0.5) * 0.25);

        // Translucent emerald-teal bog gas sheen drifting above submerged hollows
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - clamp(V.y, 0.0, 1.0), 2.6);
        float gasMask = smoothstep(0.42, 0.82, rippleA * 0.65 + rippleB * 0.35) * depthBand;
        float gasShimmer = 0.72 + 0.28 * sin(uTime * 0.8 + vWorldPos.x * 0.09 - vWorldPos.z * 0.07);
        col = mix(col, uGasSheenColor * (1.0 + uLightning * 0.65), clamp(gasMask * gasShimmer * 0.58 + fresnel * 0.24, 0.0, 0.72));

        // Subtle Franco-Belgian ink flow contour lines (distance-faded to prevent moiré)
        float hatchFade = 1.0 - smoothstep(42.0, 140.0, vFogDepth);
        float contourPhase = fract(rippleA * 4.2 + rippleB * 1.4);
        float inkLine = smoothstep(0.78, 0.88, contourPhase) * (1.0 - smoothstep(0.91, 0.98, contourPhase)) * brushBreak * hatchFade;
        col = mix(col, uInkColor, inkLine * 0.42);

        // Lacy brownish-grey reed foam around shallow margins & central Youdig islet
        float shallowMask = 1.0 - smoothstep(0.46, 0.80, bogSample);
        float foamRidge = 1.0 - abs(rippleB * 2.0 - 1.0);
        float foamSignal = shallowMask * (0.52 + 0.48 * rippleA) + pow(foamRidge, 9.0) * shallowMask * 0.65;
        float foamHalo = smoothstep(0.38, 0.60, foamSignal);
        float foamCore = smoothstep(0.62, 0.80, foamSignal);
        float foamInk = smoothstep(0.30, 0.40, foamSignal) * (1.0 - smoothstep(0.43, 0.56, foamSignal)) * brushBreak * hatchFade;
        col = mix(col, uInkColor, foamInk * 0.52);
        col = mix(col, uReedFoamColor * 0.72, foamHalo * 0.45);
        col = mix(col, uReedFoamColor * (1.02 + uLightning * 0.18), foamCore * 0.78);

        // Cold overcast storm mirror glint
        float glint = smoothstep(0.70, 0.90, rippleA * 0.5 + rippleB * 0.5) * (1.0 - foamCore);
        col += vec3(0.18, 0.24, 0.23) * glint * (0.28 + uLightning * 0.72) * (0.5 + 0.5 * fresnel);

        float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
        vec3 fogTint = mix(uFogColor, vec3(0.42, 0.48, 0.45), uLightning * 0.25);
        col = mix(col, fogTint, fogFactor * 0.90);

        gl_FragColor = vec4(col, basinAlpha * 0.95);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}
