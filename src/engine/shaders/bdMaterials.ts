import * as THREE from 'three';
import { SEA_STACKS } from '../../config/crozonWorld';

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
 * Deep damp iron-slate shadows preserve heavy medieval mood while maintaining crisp graphic-novel separation.
 */
export function createToonGradientTexture(): THREE.DataTexture {
  if (cachedToonGradient) return cachedToonGradient;

  // 4 bands: readable iron-slate shadow, cool storm mid-shadow, muted damp body, pale-silver highlight
  const bands: Array<[number, number, number]> = [
    [102, 112, 120],
    [146, 154, 160],
    [196, 200, 198],
    [242, 243, 236],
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
 * Procedural CanvasTexture with crisp Franco-Belgian fine pen cross-hatching & weathered paper grain
 * for damp medieval cloth, oiled leather, and stonework.
 */
export function createCrosshatchTexture(repeat: number | [number, number] = 1): THREE.Texture {
  if (!cachedCrosshatchTexture) {
    if (typeof document === 'undefined') {
      cachedCrosshatchTexture = makeFallbackTexture(216, 214, 208);
    } else {
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.fillStyle = '#dddcd4';
        ctx.fillRect(0, 0, size, size);

        const rand = createPrng(48271);

        // Damp weathered gouache wash mottling
        for (let i = 0; i < 150; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const r = 10 + rand() * 24;
          ctx.fillStyle =
            rand() > 0.45 ? 'rgba(92, 100, 102, 0.11)' : 'rgba(232, 232, 224, 0.10)';
          for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
              ctx.beginPath();
              ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        // Primary 45-degree fine charcoal dip-pen hatching
        ctx.strokeStyle = 'rgba(16, 20, 24, 0.22)';
        ctx.lineWidth = 0.9;
        for (let i = -size; i < size * 2; i += 7) {
          const jitter = (rand() - 0.5) * 1.8;
          ctx.beginPath();
          ctx.moveTo(i + jitter, 0);
          ctx.lineTo(i - size + jitter, size);
          ctx.stroke();
        }

        // Secondary broken pen cross-hatching
        ctx.strokeStyle = 'rgba(14, 18, 22, 0.16)';
        ctx.lineWidth = 0.8;
        for (let i = 0; i < 95; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const len = 10 + rand() * 20;
          for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
              ctx.beginPath();
              ctx.moveTo(x + ox, y + oy);
              ctx.lineTo(x + ox + len * 0.82, y + oy + len * 0.52);
              ctx.stroke();
            }
          }
        }

        // Paper grain speckle
        for (let i = 0; i < 650; i++) {
          const x = Math.floor(rand() * size);
          const y = Math.floor(rand() * size);
          ctx.fillStyle = rand() > 0.45 ? 'rgba(22, 26, 28, 0.10)' : 'rgba(242, 242, 234, 0.10)';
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
 * Grim wet Finistère coastal granite rock texture: sharp vertical cliff striations,
 * dark inked fissures, pale grey-green coastal lichen, and fine dip-pen cross-hatching.
 */
export function createGraniteRockTexture(repeat: number | [number, number] = 1): THREE.Texture {
  if (!cachedGraniteTexture) {
    if (typeof document === 'undefined') {
      cachedGraniteTexture = makeFallbackTexture(184, 188, 186);
    } else {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        const rand = createPrng(91423);

        // Weathered neutral-cool wet granite base (high enough not to double-darken vertex colors)
        ctx.fillStyle = '#d6dad6';
        ctx.fillRect(0, 0, size, size);

        // Sharp vertical & fractured basalt/granite strata
        for (let i = 0; i < 28; i++) {
          const x = (i / 28) * size;
          const w = 12 + rand() * 30;
          const shade = rand();
          ctx.fillStyle =
            shade < 0.42
              ? 'rgba(54, 62, 68, 0.30)'
              : shade < 0.72
              ? 'rgba(218, 222, 216, 0.22)'
              : 'rgba(84, 88, 82, 0.24)';
          for (const ox of [-size, 0, size]) {
            ctx.beginPath();
            ctx.moveTo(x + ox, 0);
            ctx.lineTo(x + ox + w, 0);
            ctx.lineTo(x + ox + w + (rand() - 0.5) * 16, size);
            ctx.lineTo(x + ox + (rand() - 0.5) * 16, size);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Stepped wet cleavage shelves
        for (let i = 0; i < 18; i++) {
          const y = rand() * size;
          const h = 8 + rand() * 24;
          ctx.fillStyle =
            rand() > 0.48 ? 'rgba(42, 48, 54, 0.26)' : 'rgba(210, 214, 208, 0.16)';
          ctx.fillRect(0, y, size, h);
        }

        // Muted damp grey-green coastal lichen patches
        for (let i = 0; i < 85; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const r = 6 + rand() * 18;
          ctx.fillStyle =
            rand() > 0.35 ? 'rgba(92, 108, 76, 0.24)' : 'rgba(128, 126, 104, 0.16)';
          for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
              ctx.beginPath();
              ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        // Deep jagged inked cliff cracks + cold wet silver edge highlight
        for (let c = 0; c < 24; c++) {
          let x = rand() * size;
          let y = rand() * size;
          const segs = 7 + Math.floor(rand() * 8);
          const pts: Array<[number, number]> = [[x, y]];
          for (let s = 0; s < segs; s++) {
            x += (rand() - 0.48) * 24;
            y += 16 + rand() * 32;
            pts.push([x, y]);
          }

          for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
              ctx.strokeStyle = 'rgba(222, 228, 224, 0.32)';
              ctx.lineWidth = 2.2;
              ctx.beginPath();
              pts.forEach(([px, py], idx) => {
                if (idx === 0) ctx.moveTo(px + ox + 2.0, py + oy);
                else ctx.lineTo(px + ox + 2.0, py + oy);
              });
              ctx.stroke();

              ctx.strokeStyle = 'rgba(12, 16, 20, 0.72)';
              ctx.lineWidth = 1.75;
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

        // Horizontal strata ink creases
        for (let c = 0; c < 18; c++) {
          let cx = rand() * size;
          let cy = rand() * size;
          const segs = 5 + Math.floor(rand() * 5);
          const pts: Array<[number, number]> = [[cx, cy]];
          for (let s = 0; s < segs; s++) {
            cx += 18 + rand() * 30;
            cy += (rand() - 0.5) * 12;
            pts.push([cx, cy]);
          }
          for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
              ctx.strokeStyle = 'rgba(14, 18, 22, 0.56)';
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

        // Dense Franco-Belgian engraving diagonal ink cross-hatching clusters
        ctx.strokeStyle = 'rgba(14, 18, 22, 0.28)';
        ctx.lineWidth = 0.95;
        for (let i = 0; i < 190; i++) {
          const cx = rand() * size;
          const cy = rand() * size;
          const lines = 4 + Math.floor(rand() * 6);
          const len = 14 + rand() * 20;
          for (let l = 0; l < lines; l++) {
            const lx = cx + l * 4.2;
            const ly = cy + l * 1.3;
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

        // Grit & wet granite mineral speckle
        for (let i = 0; i < 1400; i++) {
          const x = Math.floor(rand() * size);
          const y = Math.floor(rand() * size);
          ctx.fillStyle = rand() > 0.45 ? 'rgba(18, 22, 26, 0.22)' : 'rgba(225, 228, 222, 0.18)';
          ctx.fillRect(x, y, 2, 2);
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
 * Grim 14th-century weathered Breton stone masonry texture: irregular coursed granite ashlar,
 * deep charcoal inked mortar joints, damp rainwater streaks, and dark olive moss seams.
 */
export function createMasonryTexture(repeat: number | [number, number] = 1): THREE.Texture {
  if (!cachedMasonryTexture) {
    if (typeof document === 'undefined') {
      cachedMasonryTexture = makeFallbackTexture(170, 174, 170);
    } else {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        const rand = createPrng(314159);

        // Deep charcoal mortar bed
        ctx.fillStyle = '#1f2428';
        ctx.fillRect(0, 0, size, size);

        const rows = 8;
        const rowH = size / rows;
        const stonePalette = ['#b4b8b2', '#a5aca8', '#bcc0b6', '#949c9a', '#a8aba2', '#9ea39c'];

        for (let r = 0; r < rows; r++) {
          const y = r * rowH;
          const cols = 4 + (r % 2);
          const colW = size / cols;
          const offset = (r % 2) * (colW * 0.45);

          for (let c = -1; c <= cols; c++) {
            const x = c * colW + offset;
            const w = colW - 5;
            const h = rowH - 5;
            const bx = x + 2.5;
            const by = y + 2.5;

            ctx.fillStyle = stonePalette[Math.floor(rand() * stonePalette.length)];
            ctx.beginPath();
            ctx.roundRect(bx, by, w, h, 3);
            ctx.fill();

            // Cold wet top bevel
            ctx.fillStyle = 'rgba(225, 230, 224, 0.22)';
            ctx.fillRect(bx + 3, by + 2, w - 6, 5);

            // Damp bottom block shadow
            ctx.fillStyle = 'rgba(26, 32, 36, 0.30)';
            ctx.fillRect(bx + 3, by + h - 10, w - 6, 8);

            // Fine pen-and-ink stone hatching inside block
            ctx.strokeStyle = 'rgba(14, 18, 22, 0.28)';
            ctx.lineWidth = 0.9;
            const hatchCount = 5 + Math.floor(rand() * 5);
            for (let k = 0; k < hatchCount; k++) {
              const hx = bx + 6 + k * 6.5;
              ctx.beginPath();
              ctx.moveTo(hx, by + h - 4);
              ctx.lineTo(hx + 8, by + h - 18);
              ctx.stroke();
            }

            // Crisp inked stone joint border
            ctx.strokeStyle = 'rgba(12, 16, 20, 0.84)';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.roundRect(bx, by, w, h, 3);
            ctx.stroke();

            // Dark damp olive moss creeping along mortar seams
            if (rand() > 0.62) {
              const mx = bx + rand() * w;
              const my = by + (rand() > 0.5 ? 0 : h);
              ctx.fillStyle = 'rgba(66, 84, 48, 0.52)';
              ctx.beginPath();
              ctx.ellipse(
                mx,
                my,
                8 + rand() * 14,
                4 + rand() * 5,
                (rand() - 0.5) * 0.4,
                0,
                Math.PI * 2
              );
              ctx.fill();
            }
          }
        }

        // Vertical damp rainwater weathering streaks
        for (let i = 0; i < 36; i++) {
          const sx = rand() * size;
          const sw = 3 + rand() * 9;
          const grad = ctx.createLinearGradient(sx, 0, sx, size);
          grad.addColorStop(0, 'rgba(20, 26, 28, 0.20)');
          grad.addColorStop(0.5, 'rgba(20, 26, 28, 0.06)');
          grad.addColorStop(1, 'rgba(20, 26, 28, 0.20)');
          ctx.fillStyle = grad;
          ctx.fillRect(sx, 0, sw, size);
        }

        // Stone grit speckles
        for (let i = 0; i < 950; i++) {
          const x = rand() * size;
          const y = rand() * size;
          ctx.fillStyle = rand() > 0.5 ? 'rgba(16, 20, 24, 0.18)' : 'rgba(220, 224, 218, 0.14)';
          ctx.fillRect(x, y, 2, 2);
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
      cachedWoodTexture = makeFallbackTexture(168, 156, 140);
    } else {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        const rand = createPrng(77821);
        ctx.fillStyle = '#bfb4a2';
        ctx.fillRect(0, 0, size, size);

        const planks = 6;
        const plankH = size / planks;
        const plankTints = ['#c2b7a6', '#b5aa98', '#a89c8a', '#bbb09e', '#ae9f8c'];

        for (let p = 0; p < planks; p++) {
          const y0 = p * plankH;
          ctx.fillStyle = plankTints[p % plankTints.length];
          ctx.fillRect(0, y0, size, plankH);

          // Coarse weathered timber grain lines
          for (let g = 0; g < 20; g++) {
            const gy = y0 + 4 + rand() * (plankH - 8);
            ctx.strokeStyle =
              rand() > 0.3 ? 'rgba(38, 28, 20, 0.28)' : 'rgba(224, 218, 204, 0.18)';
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
            ctx.strokeStyle = 'rgba(28, 20, 14, 0.48)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.ellipse(kx, ky, 14 + rand() * 10, 5 + rand() * 3, 0, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Vertical plank butt joint + forged iron nails
          const jointX = ((p * 173 + 90) % (size - 90)) + 45;
          ctx.strokeStyle = 'rgba(14, 16, 18, 0.78)';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(jointX, y0);
          ctx.lineTo(jointX, y0 + plankH);
          ctx.stroke();

          for (const nx of [jointX - 14, jointX + 14]) {
            for (const ny of [y0 + plankH * 0.28, y0 + plankH * 0.72]) {
              ctx.fillStyle = '#15181c';
              ctx.beginPath();
              ctx.arc(nx, ny, 3.6, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = 'rgba(220, 224, 220, 0.24)';
              ctx.beginPath();
              ctx.arc(nx - 1, ny - 1, 1.2, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Bold inked horizontal plank seam
          ctx.strokeStyle = 'rgba(12, 14, 16, 0.85)';
          ctx.lineWidth = 3.0;
          ctx.beginPath();
          ctx.moveTo(0, y0);
          ctx.lineTo(size, y0);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(225, 222, 210, 0.20)';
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
 * Gritty Franco-Belgian pen-and-ink earth, damp stone, and cross-hatch splat texture
 * overlaid onto desaturated Finistère moor & cliff terrain.
 */
export function createTerrainSplatTexture(repeat: number | [number, number] = 1): THREE.Texture {
  if (!cachedTerrainTexture) {
    if (typeof document === 'undefined') {
      cachedTerrainTexture = makeFallbackTexture(208, 206, 200);
    } else {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        const rand = createPrng(55109);

        // Damp weathered cold-press neutral base
        ctx.fillStyle = '#e2e2da';
        ctx.fillRect(0, 0, size, size);

        // Rough dark-gouache earth & stone brushwork
        for (let i = 0; i < 290; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const rx = 12 + rand() * 30;
          const ry = 5 + rand() * 13;
          const angle = (rand() - 0.5) * Math.PI;
          const bright = rand() > 0.52;
          ctx.fillStyle = bright
            ? 'rgba(232, 234, 224, 0.18)'
            : 'rgba(66, 72, 68, 0.22)';

          for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
              ctx.save();
              ctx.translate(x + ox, y + oy);
              ctx.rotate(angle);
              ctx.beginPath();
              ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
          }
        }

        // Crisp hand-inked coastal turf & rock-crack tufts
        ctx.strokeStyle = 'rgba(18, 22, 24, 0.34)';
        ctx.lineWidth = 1.15;
        ctx.lineCap = 'round';
        for (let i = 0; i < 280; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const len = 7 + rand() * 14;
          const tilt = 0.22 + (rand() - 0.5) * 0.65;
          for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
              ctx.beginPath();
              ctx.moveTo(x + ox, y + oy);
              ctx.lineTo(x + ox + Math.sin(tilt) * len, y + oy - Math.cos(tilt) * len);
              ctx.stroke();
            }
          }
        }

        // Dense Franco-Belgian diagonal pen cross-hatching patches
        ctx.strokeStyle = 'rgba(14, 18, 22, 0.22)';
        ctx.lineWidth = 0.9;
        for (let i = 0; i < 160; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const count = 3 + Math.floor(rand() * 5);
          for (let k = 0; k < count; k++) {
            const dx = k * 4.8;
            for (const ox of [-size, 0, size]) {
              for (const oy of [-size, 0, size]) {
                ctx.beginPath();
                ctx.moveTo(x + ox + dx, y + oy);
                ctx.lineTo(x + ox + dx - 11, y + oy + 14);
                ctx.stroke();
              }
            }
          }
        }

        // Wet granite pebbles & grit stippling
        for (let i = 0; i < 1100; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const r = 1 + rand() * 1.8;
          ctx.fillStyle = rand() > 0.45 ? 'rgba(20, 24, 26, 0.20)' : 'rgba(224, 226, 218, 0.16)';
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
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
 * Heavy brooding 14th-century Finistère storm sky matching cove-boat.jpeg & Gemini_Generated_Gif.gif:
 * iron-grey/charcoal zenith (#222a2e) -> dense nimbus storm banks (#3d474c) ->
 * cold silver-ochre break low on the distant horizon (#7c847c), melting seamlessly into #445054 storm fog.
 */
export function createPaintedSkyTexture(): THREE.Texture {
  if (cachedPaintedSkyTexture) return cachedPaintedSkyTexture;

  if (typeof document === 'undefined') {
    cachedPaintedSkyTexture = makeFallbackTexture(68, 80, 84);
    return cachedPaintedSkyTexture;
  }

  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const rand = createPrng(88023);

    // Brooding vertical storm gradient: heavy charcoal zenith -> dense nimbus -> cold silver horizon -> fog
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0.0, '#222a2e');
    skyGrad.addColorStop(0.18, '#2f393e');
    skyGrad.addColorStop(0.35, '#3d474c');
    skyGrad.addColorStop(0.46, '#697472');
    skyGrad.addColorStop(0.505, '#7c847c');
    skyGrad.addColorStop(0.545, '#4c585c');
    skyGrad.addColorStop(0.60, '#445054');
    skyGrad.addColorStop(1.0, '#364145');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // Cold pale silver-ochre break low on the far headland horizon (restrained, bleak — NOT sunny!)
    const breakX = w * 0.62;
    const breakY = h * 0.455;
    const drawHorizonBreak = (cx: number, cy: number, rx: number, ry: number, color: string) => {
      for (const ox of [-w, 0, w]) {
        ctx.save();
        ctx.translate(cx + ox, cy);
        ctx.scale(1, ry / rx);
        const g = ctx.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx);
        g.addColorStop(0, color);
        g.addColorStop(0.52, 'rgba(132, 138, 128, 0.38)');
        g.addColorStop(1, 'rgba(68, 80, 84, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };
    drawHorizonBreak(breakX, breakY, 290, 95, 'rgba(174, 176, 158, 0.72)');
    drawHorizonBreak(breakX - 180, breakY + 10, 200, 68, 'rgba(148, 154, 144, 0.42)');
    drawHorizonBreak(w * 0.22, h * 0.46, 190, 60, 'rgba(128, 140, 140, 0.34)');

    // Faint slanted distant rain squall veils hanging under the storm clouds
    ctx.save();
    for (let i = 0; i < 11; i++) {
      const rx = (i / 11) * w + (rand() - 0.5) * 40;
      const g = ctx.createLinearGradient(rx, h * 0.28, rx + 55, h * 0.54);
      g.addColorStop(0, 'rgba(34, 42, 46, 0.24)');
      g.addColorStop(0.6, 'rgba(54, 64, 68, 0.16)');
      g.addColorStop(1, 'rgba(68, 80, 84, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(rx - 22, h * 0.28);
      ctx.lineTo(rx + 28, h * 0.28);
      ctx.lineTo(rx + 84, h * 0.54);
      ctx.lineTo(rx + 18, h * 0.54);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Heavy rolling dark iron-grey storm nimbus puffs (seamless horizontal wrap)
    const drawStormCloud = (cx: number, cy: number, rx: number, ry: number, fillStyle: string) => {
      for (const ox of [-w, 0, w]) {
        ctx.save();
        ctx.translate(cx + ox, cy);
        ctx.scale(1, ry / rx);
        const g = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
        g.addColorStop(0, fillStyle);
        g.addColorStop(0.68, fillStyle);
        g.addColorStop(1, 'rgba(42, 52, 56, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };

    // Dense upper & mid brooding storm deck
    for (let i = 0; i < 78; i++) {
      const cx = rand() * w;
      const cy = 14 + rand() * (h * 0.36);
      const rx = 56 + rand() * 124;
      const ry = 22 + rand() * 44;
      const dark = rand() > 0.35;
      drawStormCloud(
        cx,
        cy,
        rx,
        ry,
        dark ? 'rgba(32, 40, 44, 0.56)' : 'rgba(58, 68, 74, 0.44)'
      );
    }

    // Cold silver-slate backlit cloud rims low near the horizon break
    for (let i = 0; i < 34; i++) {
      const cx = rand() * w;
      const cy = h * 0.28 + rand() * (h * 0.19);
      const rx = 44 + rand() * 88;
      const ry = 12 + rand() * 22;
      const nearBreak = Math.abs(cx - breakX) < 260;
      drawStormCloud(
        cx,
        cy,
        rx,
        ry,
        nearBreak ? 'rgba(156, 160, 146, 0.30)' : 'rgba(116, 128, 130, 0.24)'
      );
    }

    // Fine charcoal gouache/ink storm cloud contour wisps
    ctx.strokeStyle = 'rgba(20, 26, 30, 0.26)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 44; i++) {
      const cx = rand() * w;
      const cy = h * 0.1 + rand() * (h * 0.34);
      const span = 50 + rand() * 115;
      for (const ox of [-w, 0, w]) {
        ctx.beginPath();
        ctx.moveTo(cx + ox - span * 0.5, cy);
        ctx.quadraticCurveTo(
          cx + ox,
          cy - (8 + rand() * 15),
          cx + ox + span * 0.5,
          cy + (rand() - 0.5) * 9
        );
        ctx.stroke();
      }
    }

    // Dense damp coastal fog band melting cleanly into scene fog (#445054)
    const mistBand = ctx.createLinearGradient(0, h * 0.48, 0, h * 0.58);
    mistBand.addColorStop(0, 'rgba(68, 80, 84, 0)');
    mistBand.addColorStop(0.55, 'rgba(68, 80, 84, 0.78)');
    mistBand.addColorStop(1, 'rgba(68, 80, 84, 1.0)');
    ctx.fillStyle = mistBand;
    ctx.fillRect(0, h * 0.48, w, h * 0.11);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedPaintedSkyTexture = tex;
  return tex;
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
 * Backwards-compatible with all existing callers and cleanly omits undefined map/bumpMap params.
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
      ? 0.065
      : options?.textureKind === 'wood'
      ? 0.05
      : options?.textureKind === 'terrain'
      ? 0.045
      : tex
      ? 0.032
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
 * Violent Stormy Finistère Atlantic Sea ShaderMaterial (V3 bleak dark-fantasy edition).
 * Matches cove-boat.jpeg & Gemini_Generated_Gif.gif: dark churning Atlantic swells (#0f1d21 / #1b3036 / #2a4449),
 * high-frequency fragment normal chop, fine dark inked trough cross-hatching, lacerated wind-whipped
 * lacy whitewater foam webs, cold silver-grey sky glints, and fierce crashing surf collars.
 * Vertex displacement uses the EXACT SAME wave formula as `getWaveHeight(x, z, uTime)` in crozonWorld.ts.
 */
export function createBretonSeaShaderMaterial(): THREE.ShaderMaterial {
  const stackVecs = SEA_STACKS.slice(0, 6).map(
    (s) => new THREE.Vector3(s.x, s.z, s.radius)
  );
  while (stackVecs.length < 6) {
    stackVecs.push(new THREE.Vector3(999, 999, 0.1));
  }

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uLightning: { value: 0 },
      uDeepColor: { value: new THREE.Color('#0f1d21') },
      uMidColor: { value: new THREE.Color('#1b3036') },
      uLightColor: { value: new THREE.Color('#2a4449') },
      uFoamColor: { value: new THREE.Color('#ced7d4') },
      uSunReflectColor: { value: new THREE.Color('#8e9896') },
      uInkColor: { value: new THREE.Color('#080f12') },
      uFogColor: { value: new THREE.Color('#4b585d') },
      uFogNear: { value: 20.0 },
      uFogFar: { value: 96.0 },
      uLightDir: { value: new THREE.Vector3(-0.36, 0.78, 0.48).normalize() },
      uCloudBreakDir: { value: new THREE.Vector3(0.42, 0.28, -0.86).normalize() },
      uSeaStacks: { value: stackVecs },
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
      uniform vec3 uDeepColor;
      uniform vec3 uMidColor;
      uniform vec3 uLightColor;
      uniform vec3 uFoamColor;
      uniform vec3 uSunReflectColor;
      uniform vec3 uInkColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform vec3 uLightDir;
      uniform vec3 uCloudBreakDir;
      uniform vec3 uSeaStacks[6];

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
        // High-frequency storm wind-chop normal perturbation in fragment shader
        vec2 chopUv = vWorldPos.xz * 0.72 + vec2(uTime * 0.55, uTime * 0.34);
        float c0 = vnoise(chopUv);
        float cx = vnoise(chopUv + vec2(0.28, 0.0));
        float cz = vnoise(chopUv + vec2(0.0, 0.28));
        vec2 chopUv2 = vWorldPos.xz * 1.65 - vec2(uTime * 0.42, -uTime * 0.62);
        float c2x = vnoise(chopUv2 + vec2(0.22, 0.0)) - vnoise(chopUv2);
        float c2z = vnoise(chopUv2 + vec2(0.0, 0.22)) - vnoise(chopUv2);

        vec3 N = normalize(vNormalW + vec3((cx - c0) * 0.48 + c2x * 0.28, 0.0, (cz - c0) * 0.48 + c2z * 0.28));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uLightDir);

        float ndl = clamp(dot(N, L), 0.0, 1.0);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

        // Domain-warped gale-streaked coordinates for lacerated lacy whitewater foam webs
        vec2 windUv = vec2(vWorldPos.x * 0.26 + vWorldPos.z * 0.09, -vWorldPos.x * 0.09 + vWorldPos.z * 0.34);
        vec2 warp = vec2(
          fbm(windUv + vec2(uTime * 0.22, -uTime * 0.14)),
          fbm(windUv + vec2(-uTime * 0.18 + 4.3, uTime * 0.24 + 1.9))
        );
        float swirlA = fbm(windUv * 1.95 + (warp - 0.5) * 2.15 + vec2(uTime * 0.24, uTime * 0.12));
        float swirlB = fbm(windUv * 3.4 - (warp - 0.5) * 1.6 + vec2(-uTime * 0.28, uTime * 0.18));
        float fineSpray = vnoise(vWorldPos.xz * 1.45 - vec2(uTime * 0.52, -uTime * 0.35));

        // 3-tone dark churning stormy Atlantic cel shading
        float shade = vWaveH * 1.25 + ndl * 0.40 + (swirlA - 0.5) * 0.36 + fresnel * 0.26;
        vec3 waterCol = uDeepColor;
        if (shade > 0.58) {
          waterCol = uLightColor;
        } else if (shade > 0.26) {
          waterCol = uMidColor;
        }

        // Fine pen-and-ink cross-hatching in deep dark wave troughs
        float troughMask = smoothstep(0.06, -0.24, vWaveH);
        float hatchA = step(0.84, fract((vWorldPos.x * 1.55 + vWorldPos.z * 1.25) * 2.3 + sin(vWorldPos.z * 0.5 + uTime * 1.4) * 0.9));
        float hatchB = step(0.88, fract((vWorldPos.x * 1.1 - vWorldPos.z * 1.65) * 2.1 - cos(vWorldPos.x * 0.45 + uTime) * 0.7));
        float troughInk = clamp(hatchA * 0.75 + hatchB * 0.55 * smoothstep(-0.08, -0.30, vWaveH), 0.0, 1.0);
        waterCol = mix(waterCol, uInkColor, troughMask * troughInk * 0.52);

        // Lacerated organic wind-whipped lacy whitewater foam webs (thin high-frequency ridged filaments)
        float ridgeA = 1.0 - abs(swirlA * 2.0 - 1.0);
        float ridgeB = 1.0 - abs(swirlB * 2.0 - 1.0);
        float webMask = smoothstep(-0.08, 0.26, vWaveH + (fineSpray - 0.5) * 0.24);
        float primaryWeb = pow(ridgeA, 18.0) * webMask;
        float secondaryLace = pow(ridgeB, 22.0) * smoothstep(0.04, 0.32, vWaveH) * step(0.42, fineSpray);
        float webSignal = max(primaryWeb, secondaryLace * 0.92);
        float veinFoam = step(0.64, webSignal);
        float veinInk = step(0.46, webSignal) - veinFoam;

        // Sharp breaking storm wave whitecaps on steepest crests
        float crestSignal = vWaveH + (swirlA - 0.5) * 0.30 + (fineSpray - 0.5) * 0.14;
        float crestFoam = step(0.44, crestSignal);
        float crestInk = step(0.36, crestSignal) - crestFoam;

        // Fierce crashing surf collars & spray rings around the 6 granite sea stacks
        float rockFoam = 0.0;
        float rockInk = 0.0;
        for (int i = 0; i < 6; i++) {
          vec3 st = uSeaStacks[i];
          float d = length(vWorldPos.xz - st.xy) - st.z;
          if (d < 4.6) {
            float ringWave1 = sin(d * 4.2 - uTime * 3.2 + swirlA * 6.0);
            float ringWave2 = sin(d * 7.5 - uTime * 4.4 + swirlB * 5.0);
            float collar = smoothstep(1.6, 0.05, d)
              + step(0.56, ringWave1) * smoothstep(4.2, 0.3, d) * 0.85
              + step(0.72, ringWave2) * smoothstep(3.0, 0.2, d) * 0.55;
            rockFoam = max(rockFoam, step(0.54, collar));
            rockInk = max(rockInk, step(0.40, collar) - step(0.54, collar));
          }
        }

        // Crashing coastal surf around cove cliffs, pebble beach & chapel/menhir islets
        float beachProx = smoothstep(14.0, 22.0, vWorldPos.z) * smoothstep(9.0, -24.0, vWorldPos.x);
        float chapelShoreProx = smoothstep(12.6, 6.2, length(vWorldPos.xz - vec2(23.0, -19.5)));
        float menhirShoreProx = smoothstep(14.2, 8.2, length(vWorldPos.xz - vec2(-24.0, 6.8)));
        float cliffProx = smoothstep(-23.0, -34.0, vWorldPos.x) + smoothstep(25.0, 36.0, vWorldPos.x);
        float shoreProx = clamp(beachProx + chapelShoreProx + menhirShoreProx + cliffProx * 0.78, 0.0, 1.0);

        float shoreBand = sin(shoreProx * 16.5 - uTime * 2.9 + swirlA * 6.2);
        float shoreSignal = shoreProx * 0.84 + shoreBand * 0.36 * shoreProx + (fineSpray - 0.5) * 0.16 * shoreProx;
        float shoreFoam = step(0.54, shoreSignal);
        float shoreInk = step(0.43, shoreSignal) - shoreFoam;

        float totalFoam = clamp(max(max(max(crestFoam, veinFoam), rockFoam), shoreFoam), 0.0, 1.0);
        float totalInk = clamp(max(max(max(crestInk, veinInk * 0.9), rockInk), shoreInk * 0.85), 0.0, 1.0) * (1.0 - totalFoam);

        vec3 col = mix(waterCol, uInkColor, totalInk * 0.64);

        // Cold silver-grey stormy sky reflection glints on wet wind-rippled wave crests
        vec3 R = reflect(-V, N);
        float skyAlign = pow(max(dot(R, normalize(uCloudBreakDir)), 0.0), 8.0);
        float silverGlint = step(0.48, skyAlign + (fineSpray - 0.5) * 0.28 + fresnel * 0.22) * (1.0 - totalFoam);
        float wetFresnel = smoothstep(0.55, 0.94, fresnel) * (1.0 - totalFoam);
        vec3 glintCol = uSunReflectColor * (1.0 + uLightning * 0.85);
        col = mix(col, glintCol, clamp(silverGlint * 0.36 + wetFresnel * 0.24, 0.0, 0.46));

        // Lacerated storm whitewater foam
        col = mix(col, uFoamColor * (0.94 + uLightning * 0.25), totalFoam * 0.90);

        // Dense wet Finistère storm fog (#445054)
        float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
        vec3 fogTint = mix(uFogColor, vec3(0.46, 0.52, 0.55), uLightning * 0.35);
        col = mix(col, fogTint, fogFactor);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.FrontSide,
  });
}

/**
 * Heavy damp cold Finistère coastal sea-mist ShaderMaterial (#7b8b8e)
 * coiling low around granite cliff bases, sea stacks, and ancient stone dolmens.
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
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 centered = vUv * 2.0 - 1.0;
        float radial = 1.0 - smoothstep(0.16, 0.98, length(centered * vec2(0.95, 1.15)));
        vec2 flowUv = vUv * vec2(2.6, 1.8) + vec2(uTime * 0.075 + uSeed * 3.1, sin(uTime * 0.09 + uSeed) * 0.14);
        float cloud = fbm(flowUv);
        float wisps = smoothstep(0.24, 0.78, cloud);

        float alpha = radial * wisps * uOpacity;
        if (alpha < 0.01) discard;

        vec3 col = mix(uColor * 0.86, uColor * 1.06, wisps);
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
