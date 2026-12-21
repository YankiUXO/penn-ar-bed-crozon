import * as THREE from 'three';
import { createToonGradientTexture } from '../engine/shaders/bdMaterials';

export type CharTextureKind =
  | 'weatheredSkin'
  | 'shavedHairBraids'
  | 'darkSkaldHair'
  | 'wolfFur'
  | 'brigandineLeather'
  | 'maritimeOilskin'
  | 'skaldEmbroidery'
  | 'marshPeatCloth'
  | 'forgedRunicSteel'
  | 'carvedOakWood';

export interface CharTexturePair {
  map: THREE.Texture;
  bumpMap: THREE.Texture;
  emissiveMap?: THREE.Texture;
}

export interface CharMaterialOptions {
  repeat?: number | [number, number];
  bumpScale?: number;
  useBump?: boolean;
  rimColor?: string | number;
  rimStrength?: number;
  rimPower?: number;
  emissive?: string | number;
  emissiveIntensity?: number;
  doubleSide?: boolean;
  transparent?: boolean;
  opacity?: number;
  useEmissiveMap?: boolean;
}

const TEXTURE_SIZE = 512;

const basePairCache = new Map<CharTextureKind, CharTexturePair>();
const repeatedTexCache = new Map<string, THREE.Texture>();

function createPrng(initialSeed: number): () => number {
  let s = initialSeed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeFallbackTexture(r: number, g: number, b: number, isColor: boolean): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function finalizeCanvasTexture(canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function getRepeated(cacheKey: string, baseTex: THREE.Texture, repeat: number | [number, number]): THREE.Texture {
  const rx = Array.isArray(repeat) ? repeat[0] : repeat;
  const ry = Array.isArray(repeat) ? repeat[1] : repeat;
  if (rx === 1 && ry === 1) return baseTex;

  const fullKey = `${cacheKey}:${rx}x${ry}`;
  const cached = repeatedTexCache.get(fullKey);
  if (cached) return cached;

  const cloned = baseTex.clone();
  cloned.wrapS = THREE.RepeatWrapping;
  cloned.wrapT = THREE.RepeatWrapping;
  cloned.repeat.set(rx, ry);
  cloned.needsUpdate = true;
  repeatedTexCache.set(fullKey, cloned);
  return cloned;
}

/**
 * Draws seamless wrapped stroke helper for tileable 512x512 Franco-Belgian canvas textures.
 */
function drawWrapped(
  size: number,
  drawFn: (ox: number, oy: number) => void,
  wrapX = true,
  wrapY = true
): void {
  const xs = wrapX ? [-size, 0, size] : [0];
  const ys = wrapY ? [-size, 0, size] : [0];
  for (let xi = 0; xi < xs.length; xi++) {
    for (let yi = 0; yi < ys.length; yi++) {
      drawFn(xs[xi], ys[yi]);
    }
  }
}

/**
 * Subtle Franco-Belgian gouache wash + fine dip-pen cross-hatching overlay shared by cloth & armor.
 */
function paintGouacheAndHatch(
  ctx: CanvasRenderingContext2D,
  bctx: CanvasRenderingContext2D,
  size: number,
  rand: () => number,
  hatchAlpha = 0.14,
  mottleCount = 110
): void {
  for (let i = 0; i < mottleCount; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 14 + rand() * 34;
    const bright = rand() > 0.48;
    ctx.fillStyle = bright ? 'rgba(255, 250, 238, 0.065)' : 'rgba(20, 22, 24, 0.075)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    bctx.fillStyle = bright ? 'rgba(220, 220, 220, 0.06)' : 'rgba(40, 40, 40, 0.06)';
    bctx.beginPath();
    bctx.arc(x, y, r * 0.75, 0, Math.PI * 2);
    bctx.fill();
  }

  ctx.strokeStyle = `rgba(14, 16, 18, ${hatchAlpha})`;
  ctx.lineWidth = 0.9;
  for (let i = -size; i < size * 2; i += 11) {
    const j = (rand() - 0.5) * 2.4;
    ctx.beginPath();
    ctx.moveTo(i + j, 0);
    ctx.lineTo(i - size * 0.72 + j, size);
    ctx.stroke();
  }
}

function buildCharTexturePair(kind: CharTextureKind): CharTexturePair {
  if (typeof document === 'undefined') {
    const map = makeFallbackTexture(208, 204, 198, true);
    const bumpMap = makeFallbackTexture(128, 128, 128, false);
    return { map, bumpMap };
  }

  const size = TEXTURE_SIZE;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  let emissiveCanvas: HTMLCanvasElement | null = null;
  let ectx: CanvasRenderingContext2D | null = null;

  // Neutral mid-height bump base
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  const seedMap: Record<CharTextureKind, number> = {
    weatheredSkin: 10133,
    shavedHairBraids: 20269,
    darkSkaldHair: 30389,
    wolfFur: 40493,
    brigandineLeather: 50599,
    maritimeOilskin: 60689,
    skaldEmbroidery: 70793,
    marshPeatCloth: 80897,
    forgedRunicSteel: 90977,
    carvedOakWood: 99103,
  };
  const rand = createPrng(seedMap[kind]);

  switch (kind) {
    case 'weatheredSkin': {
      // Gritty desaturated medieval weathered tan-ochre skin (#9f7458 -> #5e3f2d) so close-ups never clip pale-white!
      const grad = ctx.createLinearGradient(0, 0, 0, size);
      grad.addColorStop(0.0, '#a67b5e');
      grad.addColorStop(0.38, '#9f7458');
      grad.addColorStop(0.75, '#825b43');
      grad.addColorStop(1.0, '#5e3f2d');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);

      // Subtle windswept ruddy-umber cheek & brow tonal mottling
      for (let i = 0; i < 72; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const rx = 18 + rand() * 44;
        const ry = 12 + rand() * 32;
        ctx.fillStyle =
          rand() > 0.52 ? 'rgba(116, 62, 46, 0.14)' : 'rgba(68, 42, 28, 0.12)';
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, (rand() - 0.5) * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Gritty Franco-Belgian warm-umber inked facial creases (brow furrows, cheekbones, weathered folds)
      ctx.lineCap = 'round';
      for (let i = 0; i < 34; i++) {
        const x = rand() * size;
        const y = 28 + rand() * (size * 0.62);
        const len = 26 + rand() * 54;
        const curve = (rand() - 0.5) * 14;
        ctx.strokeStyle = 'rgba(64, 38, 25, 0.38)';
        ctx.lineWidth = 1.3 + rand() * 0.9;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + len * 0.5, y + curve, x + len, y + (rand() - 0.5) * 6);
        ctx.stroke();

        bctx.strokeStyle = 'rgba(48, 48, 48, 0.42)';
        bctx.lineWidth = 1.7;
        bctx.beginPath();
        bctx.moveTo(x, y);
        bctx.quadraticCurveTo(x + len * 0.5, y + curve, x + len, y);
        bctx.stroke();
      }

      // Lower-face rugged dark-umber stubble & weathered skin grain
      for (let i = 0; i < 2800; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const lowerBias = y > size * 0.54;
        ctx.fillStyle = lowerBias
          ? 'rgba(46, 30, 22, 0.24)'
          : rand() > 0.48
          ? 'rgba(66, 42, 30, 0.14)'
          : 'rgba(182, 142, 114, 0.10)';
        ctx.fillRect(x, y, lowerBias ? 1.8 : 1.4, lowerBias ? 2.4 : 1.4);

        bctx.fillStyle = rand() > 0.5 ? 'rgba(98,98,98,0.22)' : 'rgba(156,156,156,0.20)';
        bctx.fillRect(x, y, 1.5, 1.5);
      }

      // Weathered inked battle scars (muted warm-tan ridge + dark-umber cleft)
      for (let s = 0; s < 5; s++) {
        const sx = 60 + rand() * (size - 120);
        const sy = 80 + rand() * (size - 180);
        const sl = 34 + rand() * 44;
        const sa = -0.5 + rand() * 1.1;
        const ex = sx + Math.cos(sa) * sl;
        const ey = sy + Math.sin(sa) * sl;
        ctx.strokeStyle = 'rgba(176, 134, 108, 0.42)';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(56, 30, 22, 0.52)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(sx + 1, sy + 1);
        ctx.lineTo(ex + 1, ey + 1);
        ctx.stroke();

        bctx.strokeStyle = 'rgba(38, 38, 38, 0.68)';
        bctx.lineWidth = 2.0;
        bctx.beginPath();
        bctx.moveTo(sx, sy);
        bctx.lineTo(ex, ey);
        bctx.stroke();
      }
      break;
    }

    case 'shavedHairBraids': {
      // Gritty weathered dark-chestnut / ash-blond Norse-Breton hair (#6f5334 -> #4a3520, zero greenish tint!)
      ctx.fillStyle = '#5c4329';
      ctx.fillRect(0, 0, size, size);

      // Subtle shaved-fade temple stippling
      for (let i = 0; i < 1600; i++) {
        const x = rand() * size;
        const y = rand() * size;
        ctx.fillStyle = rand() > 0.5 ? 'rgba(38, 26, 16, 0.24)' : 'rgba(128, 98, 66, 0.16)';
        ctx.fillRect(x, y, 2, 3);
      }

      // Flowing longitudinal hair strands & herringbone braid chevrons
      const cols = 8;
      const colW = size / cols;
      for (let c = 0; c < cols; c++) {
        const cx = c * colW;
        // Braid column shadow edges
        ctx.fillStyle = 'rgba(22, 14, 9, 0.42)';
        ctx.fillRect(cx, 0, 4, size);
        ctx.fillRect(cx + colW - 4, 0, 4, size);

        bctx.fillStyle = '#484848';
        bctx.fillRect(cx, 0, 5, size);

        // Interlocking braided chevron pleats (rich warm chestnut & dark umber!)
        for (let y = 0; y < size; y += 26) {
          const midX = cx + colW * 0.5;
          // Left plait segment
          ctx.fillStyle = '#6f5334';
          ctx.beginPath();
          ctx.moveTo(cx + 4, y);
          ctx.lineTo(midX + 2, y + 14);
          ctx.lineTo(midX - 2, y + 26);
          ctx.lineTo(cx + 4, y + 14);
          ctx.closePath();
          ctx.fill();

          // Right plait segment (deeper chestnut-umber for 3D overlap)
          ctx.fillStyle = '#4a3520';
          ctx.beginPath();
          ctx.moveTo(cx + colW - 4, y + 12);
          ctx.lineTo(midX - 2, y + 24);
          ctx.lineTo(midX + 2, y + 36);
          ctx.lineTo(cx + colW - 4, y + 24);
          ctx.closePath();
          ctx.fill();

          // Crisp BD ink separation lines
          ctx.strokeStyle = 'rgba(18, 12, 8, 0.72)';
          ctx.lineWidth = 1.7;
          ctx.beginPath();
          ctx.moveTo(cx + 4, y);
          ctx.lineTo(midX, y + 14);
          ctx.lineTo(cx + colW - 4, y + 2);
          ctx.stroke();

          // Matching raised bump ridges
          bctx.strokeStyle = '#d8d8d8';
          bctx.lineWidth = 5;
          bctx.beginPath();
          bctx.moveTo(cx + 7, y + 7);
          bctx.lineTo(midX, y + 19);
          bctx.lineTo(cx + colW - 7, y + 9);
          bctx.stroke();

          bctx.strokeStyle = '#303030';
          bctx.lineWidth = 2;
          bctx.beginPath();
          bctx.moveTo(cx + 4, y);
          bctx.lineTo(midX, y + 14);
          bctx.lineTo(cx + colW - 4, y + 2);
          bctx.stroke();
        }
      }

      // Fine weathered chestnut & muted ash-brown hair fibers & dark ink streaks
      for (let i = 0; i < 650; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const len = 24 + rand() * 58;
        const sway = (rand() - 0.5) * 10;
        const highlight = rand() > 0.62;
        ctx.strokeStyle = highlight ? 'rgba(146, 114, 78, 0.42)' : 'rgba(26, 17, 11, 0.48)';
        ctx.lineWidth = 1.0 + rand() * 1.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + sway, y + len * 0.5, x + sway * 0.5, y + len);
        ctx.stroke();
      }
      break;
    }

    case 'darkSkaldHair': {
      // Flowing ink-streaked hair locks (neutralized luminance so it tints rich ink-black OR Yann's grizzled silver!)
      ctx.fillStyle = '#b4b8bc';
      ctx.fillRect(0, 0, size, size);

      // Sweeping bundled hair locks with tonal banding
      for (let i = 0; i < 24; i++) {
        const bx = (i / 24) * size;
        const bw = 18 + rand() * 16;
        const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
        g.addColorStop(0.0, 'rgba(34, 38, 44, 0.52)');
        g.addColorStop(0.35, 'rgba(218, 224, 230, 0.44)');
        g.addColorStop(0.65, 'rgba(164, 170, 178, 0.25)');
        g.addColorStop(1.0, 'rgba(26, 30, 36, 0.56)');
        ctx.fillStyle = g;
        ctx.fillRect(bx, 0, bw, size);

        const bg = bctx.createLinearGradient(bx, 0, bx + bw, 0);
        bg.addColorStop(0.0, '#383838');
        bg.addColorStop(0.5, '#dcdcdc');
        bg.addColorStop(1.0, '#383838');
        bctx.fillStyle = bg;
        bctx.fillRect(bx, 0, bw, size);
      }

      // Fine curved flowing hair strands & dip-pen streaks
      ctx.lineCap = 'round';
      for (let i = 0; i < 950; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const len = 40 + rand() * 95;
        const wave = (rand() - 0.5) * 16;
        const isDark = rand() > 0.36;
        ctx.strokeStyle = isDark ? 'rgba(22, 24, 28, 0.48)' : 'rgba(244, 248, 252, 0.45)';
        ctx.lineWidth = 0.9 + rand() * 1.8;
        drawWrapped(
          size,
          (ox, oy) => {
            ctx.beginPath();
            ctx.moveTo(x + ox, y + oy);
            ctx.bezierCurveTo(
              x + ox + wave,
              y + oy + len * 0.35,
              x + ox - wave * 0.8,
              y + oy + len * 0.7,
              x + ox + wave * 0.3,
              y + oy + len
            );
            ctx.stroke();
          },
          true,
          true
        );

        bctx.strokeStyle = isDark ? 'rgba(54, 54, 54, 0.36)' : 'rgba(218, 218, 218, 0.38)';
        bctx.lineWidth = 1.4;
        bctx.beginPath();
        bctx.moveTo(x, y);
        bctx.quadraticCurveTo(x + wave, y + len * 0.5, x + wave * 0.3, y + len);
        bctx.stroke();
      }
      break;
    }

    case 'wolfFur': {
      // Lush layered shaggy grey-brown Breton wolf-fur pelt with dark charcoal roots & crisp inked tips!
      ctx.fillStyle = '#6c665d';
      ctx.fillRect(0, 0, size, size);

      bctx.fillStyle = '#4e4e4e';
      bctx.fillRect(0, 0, size, size);

      // Soft undercoat pelage mottling (ash-grey, tawny-brown, dark slate underfur)
      for (let i = 0; i < 90; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const rx = 24 + rand() * 48;
        const ry = 36 + rand() * 64;
        const roll = rand();
        ctx.fillStyle =
          roll < 0.35
            ? 'rgba(42, 38, 34, 0.32)'
            : roll < 0.72
            ? 'rgba(156, 150, 138, 0.28)'
            : 'rgba(116, 102, 84, 0.26)';
        drawWrapped(size, (ox, oy) => {
          ctx.beginPath();
          ctx.ellipse(x + ox, y + oy, rx, ry, (rand() - 0.5) * 0.3, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      // Layered overlapping shaggy wolf-fur locks (painted top-to-bottom like overlapping shingles!)
      const rows = 16;
      for (let r = 0; r < rows; r++) {
        const baseY = (r / rows) * size;
        const tufts = 14;
        for (let t = 0; t < tufts; t++) {
          const tx = (t / tufts) * size + (rand() - 0.5) * 28;
          const ty = baseY + (rand() - 0.5) * 14;
          const tw = 16 + rand() * 20;
          const tl = 42 + rand() * 42;
          const lean = (rand() - 0.5) * 18;
          const tone = rand();

          drawWrapped(size, (ox, oy) => {
            const x0 = tx + ox;
            const y0 = ty + oy;

            // Cast drop shadow under each shaggy tuft
            ctx.fillStyle = 'rgba(18, 17, 16, 0.42)';
            ctx.beginPath();
            ctx.moveTo(x0 - tw * 0.52, y0 + 4);
            ctx.quadraticCurveTo(x0 + lean * 0.4, y0 + tl * 0.65, x0 + lean, y0 + tl + 6);
            ctx.quadraticCurveTo(x0 + tw * 0.4, y0 + tl * 0.55, x0 + tw * 0.52, y0 + 4);
            ctx.closePath();
            ctx.fill();

            // Tuft body gradient: dark root -> ash-taupe mid -> frosted silver-umber tip
            const tg = ctx.createLinearGradient(x0, y0, x0 + lean, y0 + tl);
            if (tone < 0.36) {
              tg.addColorStop(0.0, '#443e38');
              tg.addColorStop(0.45, '#7e776c');
              tg.addColorStop(0.85, '#b6b0a2');
              tg.addColorStop(1.0, '#3a3632');
            } else if (tone < 0.72) {
              tg.addColorStop(0.0, '#4f463d');
              tg.addColorStop(0.5, '#968c7c');
              tg.addColorStop(0.88, '#cbc4b4');
              tg.addColorStop(1.0, '#423c36');
            } else {
              tg.addColorStop(0.0, '#363330');
              tg.addColorStop(0.55, '#686259');
              tg.addColorStop(0.9, '#9f998c');
              tg.addColorStop(1.0, '#292624');
            }
            ctx.fillStyle = tg;
            ctx.beginPath();
            ctx.moveTo(x0 - tw * 0.48, y0);
            ctx.quadraticCurveTo(x0 - tw * 0.18 + lean * 0.5, y0 + tl * 0.6, x0 + lean, y0 + tl);
            ctx.quadraticCurveTo(x0 + tw * 0.25 + lean * 0.45, y0 + tl * 0.52, x0 + tw * 0.48, y0);
            ctx.closePath();
            ctx.fill();

            // Crisp Franco-Belgian ink outline on fur tuft tips
            ctx.strokeStyle = 'rgba(18, 17, 16, 0.68)';
            ctx.lineWidth = 1.4;
            ctx.stroke();

            // Bump map tuft ridge (bright center, dark edge)
            const bg = bctx.createLinearGradient(x0, y0, x0 + lean, y0 + tl);
            bg.addColorStop(0.0, '#787878');
            bg.addColorStop(0.45, '#e8e8e8');
            bg.addColorStop(1.0, '#303030');
            bctx.fillStyle = bg;
            bctx.beginPath();
            bctx.moveTo(x0 - tw * 0.42, y0);
            bctx.quadraticCurveTo(x0 + lean * 0.5, y0 + tl * 0.6, x0 + lean, y0 + tl);
            bctx.quadraticCurveTo(x0 + tw * 0.2 + lean * 0.4, y0 + tl * 0.5, x0 + tw * 0.42, y0);
            bctx.closePath();
            bctx.fill();
          });
        }
      }

      // Fine individual guard hairs & ink accents across tufts
      ctx.lineCap = 'round';
      for (let i = 0; i < 900; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const len = 14 + rand() * 30;
        const drift = (rand() - 0.5) * 9;
        const bright = rand() > 0.54;
        ctx.strokeStyle = bright ? 'rgba(228, 222, 208, 0.52)' : 'rgba(22, 20, 18, 0.52)';
        ctx.lineWidth = 0.9 + rand() * 1.1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + drift * 0.5, y + len * 0.55, x + drift, y + len);
        ctx.stroke();
      }
      break;
    }

    case 'brigandineLeather': {
      // Riveted oiled brown medieval brigandine leather armor plates, cross-stitching & brass studs
      ctx.fillStyle = '#8b684d';
      ctx.fillRect(0, 0, size, size);

      paintGouacheAndHatch(ctx, bctx, size, rand, 0.16, 130);

      // Leather pebble grain & wear scuffs
      for (let i = 0; i < 2200; i++) {
        const x = rand() * size;
        const y = rand() * size;
        ctx.fillStyle = rand() > 0.46 ? 'rgba(28, 19, 13, 0.18)' : 'rgba(196, 162, 126, 0.15)';
        ctx.fillRect(x, y, 2, 2);
        bctx.fillStyle = rand() > 0.5 ? 'rgba(100,100,100,0.22)' : 'rgba(160,160,160,0.22)';
        bctx.fillRect(x, y, 2, 2);
      }

      // Overlapping brigandine vertical/horizontal leather armor plates
      const cols = 4;
      const rows = 4;
      const cw = size / cols;
      const rh = size / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * cw;
          const y = r * rh;
          const toneShift = (rand() - 0.5) * 18;
          ctx.fillStyle = `rgba(${Math.round(132 + toneShift)}, ${Math.round(96 + toneShift * 0.8)}, ${Math.round(68 + toneShift * 0.6)}, 0.42)`;
          ctx.fillRect(x + 4, y + 4, cw - 8, rh - 8);

          // Worn pale edge bevel at top-left, deep ink shadow at bottom-right
          ctx.strokeStyle = 'rgba(218, 186, 148, 0.38)';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(x + 5, y + rh - 5);
          ctx.lineTo(x + 5, y + 5);
          ctx.lineTo(x + cw - 5, y + 5);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(16, 12, 10, 0.82)';
          ctx.lineWidth = 3.2;
          ctx.strokeRect(x + 2, y + 2, cw - 4, rh - 4);

          bctx.strokeStyle = '#242424';
          bctx.lineWidth = 4.5;
          bctx.strokeRect(x + 2, y + 2, cw - 4, rh - 4);
          bctx.strokeStyle = '#c8c8c8';
          bctx.lineWidth = 2.2;
          bctx.strokeRect(x + 6, y + 6, cw - 12, rh - 12);

          // Hand-stitched waxed linen cross-stitching inside plate perimeter
          ctx.strokeStyle = 'rgba(220, 200, 162, 0.62)';
          ctx.lineWidth = 1.6;
          for (let sx = x + 14; sx < x + cw - 14; sx += 14) {
            ctx.beginPath();
            ctx.moveTo(sx - 3, y + 9);
            ctx.lineTo(sx + 3, y + 13);
            ctx.moveTo(sx + 3, y + 9);
            ctx.lineTo(sx - 3, y + 13);
            ctx.stroke();
          }
          for (let sy = y + 18; sy < y + rh - 14; sy += 16) {
            ctx.beginPath();
            ctx.moveTo(x + 9, sy);
            ctx.lineTo(x + 13, sy + 7);
            ctx.stroke();
          }

          // Four embossed hammered brass/iron rivet studs per brigandine plate
          const studOffsets: Array<[number, number]> = [
            [x + 24, y + 26],
            [x + cw - 24, y + 26],
            [x + 24, y + rh - 24],
            [x + cw - 24, y + rh - 24],
          ];
          for (const [rx, ry] of studOffsets) {
            // Cast shadow
            ctx.fillStyle = 'rgba(14, 10, 8, 0.72)';
            ctx.beginPath();
            ctx.arc(rx + 2.5, ry + 2.5, 7.5, 0, Math.PI * 2);
            ctx.fill();
            // Brass dome
            const sg = ctx.createRadialGradient(rx - 2, ry - 2, 1, rx, ry, 7);
            sg.addColorStop(0.0, '#f0d89e');
            sg.addColorStop(0.55, '#b68e4c');
            sg.addColorStop(1.0, '#3e2d18');
            ctx.fillStyle = sg;
            ctx.beginPath();
            ctx.arc(rx, ry, 6.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#14100d';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            // Bump stud dome
            const bsg = bctx.createRadialGradient(rx - 1, ry - 1, 1, rx, ry, 7);
            bsg.addColorStop(0.0, '#ffffff');
            bsg.addColorStop(0.7, '#b0b0b0');
            bsg.addColorStop(1.0, '#282828');
            bctx.fillStyle = bsg;
            bctx.beginPath();
            bctx.arc(rx, ry, 7, 0, Math.PI * 2);
            bctx.fill();
          }
        }
      }

      // Diagonal scratch scuffs across armor leather
      for (let i = 0; i < 48; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const len = 18 + rand() * 44;
        const ang = (rand() - 0.5) * 1.4;
        ctx.strokeStyle = rand() > 0.45 ? 'rgba(202, 168, 128, 0.28)' : 'rgba(20, 14, 10, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
        ctx.stroke();
      }
      break;
    }

    case 'maritimeOilskin': {
      // Salt-stained weathered waxed canvas/oilskin with heavy stitched seams, creases & brass buttons
      // Kept neutral-luminous so it tints cleanly to slate-navy (Passeur) OR olive-brown (Yann)!
      ctx.fillStyle = '#aeb6ba';
      ctx.fillRect(0, 0, size, size);

      // Vertical rain-darkened fabric folds & waxed sheen streaks
      for (let i = 0; i < 56; i++) {
        const x = rand() * size;
        const w = 14 + rand() * 38;
        const dark = rand() > 0.45;
        const g = ctx.createLinearGradient(x, 0, x + w, 0);
        g.addColorStop(0.0, 'rgba(0,0,0,0)');
        g.addColorStop(0.5, dark ? 'rgba(18, 24, 30, 0.24)' : 'rgba(244, 248, 250, 0.20)');
        g.addColorStop(1.0, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, w, size);

        const bg = bctx.createLinearGradient(x, 0, x + w, 0);
        bg.addColorStop(0.0, 'rgba(128,128,128,0)');
        bg.addColorStop(0.5, dark ? 'rgba(64,64,64,0.45)' : 'rgba(196,196,196,0.45)');
        bg.addColorStop(1.0, 'rgba(128,128,128,0)');
        bctx.fillStyle = bg;
        bctx.fillRect(x, 0, w, size);
      }

      // Coarse heavy waxed sailcloth cross-weave
      ctx.strokeStyle = 'rgba(20, 26, 30, 0.14)';
      ctx.lineWidth = 1.0;
      bctx.strokeStyle = 'rgba(104, 104, 104, 0.28)';
      bctx.lineWidth = 1.0;
      for (let i = 0; i < size; i += 5) {
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(size, i);
        ctx.moveTo(i, 0);
        ctx.lineTo(i, size);
        ctx.stroke();
        if (i % 10 === 0) {
          bctx.beginPath();
          bctx.moveTo(0, i);
          bctx.lineTo(size, i);
          bctx.moveTo(i, 0);
          bctx.lineTo(i, size);
          bctx.stroke();
        }
      }

      // Heavy stitched double-welted mariner coat seams + whip-stitching
      for (const sx of [96, 256, 416]) {
        ctx.strokeStyle = 'rgba(14, 18, 22, 0.72)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, size);
        ctx.stroke();

        bctx.strokeStyle = '#282828';
        bctx.lineWidth = 4.0;
        bctx.beginPath();
        bctx.moveTo(sx, 0);
        bctx.lineTo(sx, size);
        bctx.stroke();

        // Waxed twine stitches running parallel to seam
        ctx.strokeStyle = 'rgba(226, 218, 198, 0.65)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([7, 7]);
        ctx.beginPath();
        ctx.moveTo(sx - 6, 0);
        ctx.lineTo(sx - 6, size);
        ctx.moveTo(sx + 6, 0);
        ctx.lineTo(sx + 6, size);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Horizontal welt seam + distressed antique brass buttons along center placket
      ctx.strokeStyle = 'rgba(14, 18, 22, 0.64)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, 172);
      ctx.lineTo(size, 172);
      ctx.moveTo(0, 360);
      ctx.lineTo(size, 360);
      ctx.stroke();

      for (let by = 48; by < size; by += 86) {
        const bx = 278;
        ctx.fillStyle = 'rgba(14, 16, 18, 0.65)';
        ctx.beginPath();
        ctx.arc(bx + 2, by + 2, 8.5, 0, Math.PI * 2);
        ctx.fill();
        const bt = ctx.createRadialGradient(bx - 2, by - 2, 1, bx, by, 8);
        bt.addColorStop(0.0, '#f2d995');
        bt.addColorStop(0.6, '#b58d42');
        bt.addColorStop(1.0, '#4a3615');
        ctx.fillStyle = bt;
        ctx.beginPath();
        ctx.arc(bx, by, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#181410';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        bctx.fillStyle = '#f2f2f2';
        bctx.beginPath();
        bctx.arc(bx, by, 8, 0, Math.PI * 2);
        bctx.fill();
      }

      // Salt-spray tide mottling near lower hem + BD pen hatching creases
      for (let i = 0; i < 75; i++) {
        const x = rand() * size;
        const y = size * 0.62 + rand() * size * 0.38;
        const r = 8 + rand() * 24;
        ctx.fillStyle = 'rgba(232, 238, 240, 0.16)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      paintGouacheAndHatch(ctx, bctx, size, rand, 0.13, 60);
      break;
    }

    case 'skaldEmbroidery': {
      // Rich dark plum-charcoal woven medieval wool with ornate tarnished antique-gold Celtic knotwork borders!
      ctx.fillStyle = '#624864';
      ctx.fillRect(0, 0, size, size);

      // Subtle diagonal herringbone wool twill
      ctx.lineWidth = 1.0;
      for (let y = 0; y < size; y += 8) {
        for (let x = 0; x < size; x += 16) {
          ctx.strokeStyle = 'rgba(24, 16, 28, 0.20)';
          ctx.beginPath();
          ctx.moveTo(x, y + 8);
          ctx.lineTo(x + 8, y);
          ctx.lineTo(x + 16, y + 8);
          ctx.stroke();
        }
      }

      paintGouacheAndHatch(ctx, bctx, size, rand, 0.12, 95);

      // Subtle vertical damask brocade diamond motif in main wool field
      ctx.strokeStyle = 'rgba(154, 122, 92, 0.22)';
      ctx.lineWidth = 1.4;
      for (let y = 112; y < size - 112; y += 64) {
        for (let x = 32; x < size; x += 64) {
          ctx.beginPath();
          ctx.moveTo(x, y - 16);
          ctx.lineTo(x + 16, y);
          ctx.lineTo(x, y + 16);
          ctx.lineTo(x - 16, y);
          ctx.closePath();
          ctx.stroke();
        }
      }

      // Ornate tarnished antique-gold Celtic interlaced knotwork border bands (top & bottom)
      const drawCelticBand = (centerY: number) => {
        // Dark velvet trim backing strip
        ctx.fillStyle = 'rgba(24, 16, 28, 0.72)';
        ctx.fillRect(0, centerY - 38, size, 76);
        bctx.fillStyle = '#9a9a9a';
        bctx.fillRect(0, centerY - 38, size, 76);

        // Outer gold piping borders with dark ink outlines
        for (const dy of [-32, -25, 25, 32]) {
          ctx.strokeStyle = '#181216';
          ctx.lineWidth = 4.6;
          ctx.beginPath();
          ctx.moveTo(0, centerY + dy);
          ctx.lineTo(size, centerY + dy);
          ctx.stroke();

          ctx.strokeStyle = dy === -32 || dy === 32 ? '#e2be68' : '#b8903e';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(0, centerY + dy);
          ctx.lineTo(size, centerY + dy);
          ctx.stroke();

          bctx.strokeStyle = '#efefef';
          bctx.lineWidth = 3.0;
          bctx.beginPath();
          bctx.moveTo(0, centerY + dy);
          bctx.lineTo(size, centerY + dy);
          bctx.stroke();
        }

        // Interlaced Celtic figure-8 knotwork & spiral bosses
        const step = 64;
        for (let x = 0; x < size; x += step) {
          const cx = x + step * 0.5;
          // Wave ribbon 1
          ctx.strokeStyle = '#161012';
          ctx.lineWidth = 7.5;
          ctx.beginPath();
          ctx.moveTo(x, centerY - 14);
          ctx.bezierCurveTo(x + 20, centerY - 14, x + 12, centerY + 14, cx, centerY + 14);
          ctx.bezierCurveTo(x + 52, centerY + 14, x + 44, centerY - 14, x + step, centerY - 14);
          ctx.stroke();

          ctx.strokeStyle = '#dcb55b';
          ctx.lineWidth = 4.0;
          ctx.stroke();

          // Wave ribbon 2 (interlaced opposite phase)
          ctx.strokeStyle = '#161012';
          ctx.lineWidth = 7.5;
          ctx.beginPath();
          ctx.moveTo(x, centerY + 14);
          ctx.bezierCurveTo(x + 20, centerY + 14, x + 12, centerY - 14, cx, centerY - 14);
          ctx.bezierCurveTo(x + 52, centerY - 14, x + 44, centerY + 14, x + step, centerY + 14);
          ctx.stroke();

          ctx.strokeStyle = '#f0cf7b';
          ctx.lineWidth = 3.8;
          ctx.stroke();

          // Center gold spiral knot boss
          ctx.fillStyle = '#c89e46';
          ctx.beginPath();
          ctx.arc(cx, centerY, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#1a1214';
          ctx.lineWidth = 1.6;
          ctx.stroke();

          // Bump map raised embroidery threads
          bctx.strokeStyle = '#f4f4f4';
          bctx.lineWidth = 4.5;
          bctx.beginPath();
          bctx.moveTo(x, centerY - 14);
          bctx.bezierCurveTo(x + 20, centerY - 14, x + 12, centerY + 14, cx, centerY + 14);
          bctx.bezierCurveTo(x + 52, centerY + 14, x + 44, centerY - 14, x + step, centerY - 14);
          bctx.stroke();
          bctx.beginPath();
          bctx.moveTo(x, centerY + 14);
          bctx.bezierCurveTo(x + 20, centerY + 14, x + 12, centerY - 14, cx, centerY - 14);
          bctx.bezierCurveTo(x + 52, centerY - 14, x + 44, centerY + 14, x + step, centerY + 14);
          bctx.stroke();
        }
      };

      drawCelticBand(54);
      drawCelticBand(size - 58);
      break;
    }

    case 'marshPeatCloth': {
      // Tattered damp peat-moss linen with dark bog mud splatter, frayed loose threads & inked rune stitchery
      ctx.fillStyle = '#62735e';
      ctx.fillRect(0, 0, size, size);

      // Coarse uneven medieval burlap/linen weave
      for (let i = 0; i < size; i += 6) {
        const jitter = (rand() - 0.5) * 1.5;
        ctx.strokeStyle = i % 12 === 0 ? 'rgba(20, 28, 22, 0.22)' : 'rgba(136, 154, 126, 0.16)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, i + jitter);
        ctx.lineTo(size, i - jitter);
        ctx.moveTo(i - jitter, 0);
        ctx.lineTo(i + jitter, size);
        ctx.stroke();

        bctx.strokeStyle = i % 12 === 0 ? '#5c5c5c' : '#a8a8a8';
        bctx.lineWidth = 1.2;
        bctx.beginPath();
        bctx.moveTo(0, i);
        bctx.lineTo(size, i);
        bctx.moveTo(i, 0);
        bctx.lineTo(i, size);
        bctx.stroke();
      }

      // Damp moss-olive & peat blotches
      for (let i = 0; i < 85; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 14 + rand() * 38;
        const roll = rand();
        ctx.fillStyle =
          roll < 0.42
            ? 'rgba(34, 44, 34, 0.24)'
            : roll < 0.78
            ? 'rgba(112, 134, 96, 0.22)'
            : 'rgba(66, 56, 42, 0.24)';
        drawWrapped(size, (ox, oy) => {
          ctx.beginPath();
          ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      // Dark peat-bog mud splatter darkening toward lower hem
      const mudGrad = ctx.createLinearGradient(0, size * 0.55, 0, size);
      mudGrad.addColorStop(0.0, 'rgba(24, 22, 18, 0)');
      mudGrad.addColorStop(0.65, 'rgba(30, 26, 20, 0.34)');
      mudGrad.addColorStop(1.0, 'rgba(18, 16, 13, 0.62)');
      ctx.fillStyle = mudGrad;
      ctx.fillRect(0, size * 0.55, size, size * 0.45);

      for (let i = 0; i < 160; i++) {
        const x = rand() * size;
        const y = size * 0.52 + rand() * size * 0.48;
        const r = 2 + rand() * 7;
        ctx.fillStyle = 'rgba(22, 20, 16, 0.46)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Frayed hanging marsh fibers & ragged tear seams
      for (let i = 0; i < 260; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const len = 18 + rand() * 42;
        ctx.strokeStyle = rand() > 0.5 ? 'rgba(16, 22, 18, 0.42)' : 'rgba(154, 168, 134, 0.32)';
        ctx.lineWidth = 1.0 + rand() * 1.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + (rand() - 0.5) * 14, y + len * 0.5, x + (rand() - 0.5) * 18, y + len);
        ctx.stroke();
      }

      // Hand-stitched pale-bone & lichen-teal Celtic druid rune stitchery band
      const runeY = size * 0.72;
      ctx.strokeStyle = 'rgba(168, 206, 178, 0.62)';
      ctx.lineWidth = 2.2;
      bctx.strokeStyle = '#e0e0e0';
      bctx.lineWidth = 2.6;
      for (let x = 28; x < size - 20; x += 52) {
        const drawRune = (c: CanvasRenderingContext2D) => {
          c.beginPath();
          c.moveTo(x, runeY - 18);
          c.lineTo(x, runeY + 18);
          c.moveTo(x, runeY - 10);
          c.lineTo(x + 12, runeY - 18);
          c.moveTo(x, runeY + 2);
          c.lineTo(x - 11, runeY - 6);
          c.moveTo(x, runeY + 6);
          c.lineTo(x + 11, runeY + 16);
          c.stroke();
        };
        drawRune(ctx);
        drawRune(bctx);
      }
      break;
    }

    case 'forgedRunicSteel': {
      // Hammered dark iron/steel with worn edge highlights & engraved glowing pale-cyan Celtic runes!
      emissiveCanvas = document.createElement('canvas');
      emissiveCanvas.width = size;
      emissiveCanvas.height = size;
      ectx = emissiveCanvas.getContext('2d')!;
      ectx.fillStyle = '#000000';
      ectx.fillRect(0, 0, size, size);

      ctx.fillStyle = '#6f7a80';
      ctx.fillRect(0, 0, size, size);

      // Hammered blacksmith dimple facets
      for (let i = 0; i < 180; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const rx = 10 + rand() * 24;
        const ry = 8 + rand() * 20;
        const bright = rand() > 0.5;
        ctx.fillStyle = bright ? 'rgba(196, 210, 216, 0.18)' : 'rgba(20, 24, 28, 0.24)';
        drawWrapped(size, (ox, oy) => {
          ctx.beginPath();
          ctx.ellipse(x + ox, y + oy, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
          ctx.fill();
        });

        bctx.fillStyle = bright ? 'rgba(176,176,176,0.34)' : 'rgba(80,80,80,0.34)';
        bctx.beginPath();
        bctx.ellipse(x, y, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
        bctx.fill();
      }

      // Fine forged steel scratches & metallic edge wear
      for (let i = 0; i < 160; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const len = 14 + rand() * 48;
        const a = (rand() - 0.5) * 0.9;
        ctx.strokeStyle = rand() > 0.4 ? 'rgba(218, 228, 232, 0.28)' : 'rgba(18, 22, 26, 0.36)';
        ctx.lineWidth = 0.9 + rand() * 0.8;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
        ctx.stroke();
      }

      // Beveled iron border trim with bright edge highlights
      ctx.strokeStyle = 'rgba(16, 20, 24, 0.82)';
      ctx.lineWidth = 6;
      ctx.strokeRect(10, 10, size - 20, size - 20);
      ctx.strokeStyle = 'rgba(220, 234, 238, 0.48)';
      ctx.lineWidth = 2.4;
      ctx.strokeRect(16, 16, size - 32, size - 32);

      // Deeply engraved glowing pale-cyan Celtic diamond & angular rune channels (matching dolmen-combat.jpeg!)
      const drawGlowingRune = (pathFn: (c: CanvasRenderingContext2D) => void) => {
        // Dark incised chisel bevel on color map
        ctx.strokeStyle = '#122226';
        ctx.lineWidth = 8.5;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        pathFn(ctx);
        ctx.stroke();

        // Soft cyan aura
        ctx.strokeStyle = 'rgba(84, 238, 224, 0.62)';
        ctx.lineWidth = 5.2;
        pathFn(ctx);
        ctx.stroke();

        // Bright pale-cyan rune core
        ctx.strokeStyle = '#b4fff6';
        ctx.lineWidth = 2.4;
        pathFn(ctx);
        ctx.stroke();

        // Deeply engraved groove on bump map
        bctx.strokeStyle = '#181818';
        bctx.lineWidth = 6.5;
        bctx.lineJoin = 'round';
        pathFn(bctx);
        bctx.stroke();

        // Emissive map glow
        if (ectx) {
          ectx.strokeStyle = '#4de8db';
          ectx.lineWidth = 6.5;
          ectx.lineJoin = 'round';
          ectx.lineCap = 'round';
          pathFn(ectx);
          ectx.stroke();
          ectx.strokeStyle = '#d4fffb';
          ectx.lineWidth = 2.6;
          pathFn(ectx);
          ectx.stroke();
        }
      };

      // Central concentric Celtic runic diamond medallion
      drawGlowingRune((c) => {
        c.beginPath();
        c.moveTo(256, 148);
        c.lineTo(356, 256);
        c.lineTo(256, 364);
        c.lineTo(156, 256);
        c.closePath();
      });
      drawGlowingRune((c) => {
        c.beginPath();
        c.moveTo(256, 198);
        c.lineTo(308, 256);
        c.lineTo(256, 314);
        c.lineTo(204, 256);
        c.closePath();
      });

      // Top & bottom zig-zag Breton rune bands
      for (const ry of [66, size - 66]) {
        drawGlowingRune((c) => {
          c.beginPath();
          for (let x = 36; x <= size - 36; x += 44) {
            const dy = ((x - 36) / 44) % 2 === 0 ? -14 : 14;
            if (x === 36) c.moveTo(x, ry + dy);
            else c.lineTo(x, ry + dy);
          }
        });
      }
      break;
    }

    case 'carvedOakWood': {
      // Weathered dark ash/oak wood grain with flowing organic fibers, ink cracks & carved notches
      ctx.fillStyle = '#9a7a5c';
      ctx.fillRect(0, 0, size, size);

      // Longitudinal wavy wood grain fibers
      for (let i = 0; i < 150; i++) {
        const bx = rand() * size;
        const amp = 4 + rand() * 10;
        const freq = 1 + Math.floor(rand() * 2);
        const phase = rand() * Math.PI * 2;
        const dark = rand() > 0.35;
        ctx.strokeStyle = dark ? 'rgba(34, 22, 14, 0.34)' : 'rgba(196, 166, 130, 0.26)';
        ctx.lineWidth = 1.0 + rand() * 2.2;
        ctx.beginPath();
        for (let y = 0; y <= size; y += 16) {
          const x = bx + Math.sin((y / size) * Math.PI * 2 * freq + phase) * amp;
          if (y === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        bctx.strokeStyle = dark ? 'rgba(64, 64, 64, 0.42)' : 'rgba(192, 192, 192, 0.38)';
        bctx.lineWidth = 1.8;
        bctx.beginPath();
        for (let y = 0; y <= size; y += 16) {
          const x = bx + Math.sin((y / size) * Math.PI * 2 * freq + phase) * amp;
          if (y === 0) bctx.moveTo(x, y);
          else bctx.lineTo(x, y);
        }
        bctx.stroke();
      }

      // Organic wood knots
      for (let k = 0; k < 6; k++) {
        const kx = 48 + rand() * (size - 96);
        const ky = 48 + rand() * (size - 96);
        const rx = 8 + rand() * 8;
        const ry = 22 + rand() * 18;
        ctx.strokeStyle = 'rgba(24, 15, 10, 0.56)';
        ctx.lineWidth = 1.8;
        for (let ring = 1; ring <= 3; ring++) {
          ctx.beginPath();
          ctx.ellipse(kx, ky, rx * ring * 0.48, ry * ring * 0.48, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        bctx.strokeStyle = '#383838';
        bctx.lineWidth = 2.0;
        bctx.beginPath();
        bctx.ellipse(kx, ky, rx, ry, 0, 0, Math.PI * 2);
        bctx.stroke();
      }

      // Sharp vertical inked desiccation cracks
      for (let c = 0; c < 14; c++) {
        let x = rand() * size;
        let y = rand() * size;
        const segs = 5 + Math.floor(rand() * 5);
        ctx.strokeStyle = 'rgba(16, 12, 9, 0.72)';
        ctx.lineWidth = 1.5;
        bctx.strokeStyle = '#181818';
        bctx.lineWidth = 2.2;
        ctx.beginPath();
        bctx.beginPath();
        ctx.moveTo(x, y);
        bctx.moveTo(x, y);
        for (let s = 0; s < segs; s++) {
          x += (rand() - 0.5) * 6;
          y += 14 + rand() * 20;
          ctx.lineTo(x, y);
          bctx.lineTo(x, y);
        }
        ctx.stroke();
        bctx.stroke();
      }
      break;
    }
  }

  const pair: CharTexturePair = {
    map: finalizeCanvasTexture(colorCanvas, true),
    bumpMap: finalizeCanvasTexture(bumpCanvas, false),
  };
  if (emissiveCanvas) {
    pair.emissiveMap = finalizeCanvasTexture(emissiveCanvas, true);
  }
  return pair;
}

/**
 * Returns cached 512px Franco-Belgian procedural albedo & bump texture pair for the given character material kind.
 */
export function getCharTexturePair(
  kind: CharTextureKind,
  repeat: number | [number, number] = 1
): CharTexturePair {
  let base = basePairCache.get(kind);
  if (!base) {
    base = buildCharTexturePair(kind);
    basePairCache.set(kind, base);
  }

  const map = getRepeated(`char-map:${kind}`, base.map, repeat);
  const bumpMap = getRepeated(`char-bump:${kind}`, base.bumpMap, repeat);
  const emissiveMap = base.emissiveMap
    ? getRepeated(`char-emissive:${kind}`, base.emissiveMap, repeat)
    : undefined;

  return { map, bumpMap, emissiveMap };
}

/**
 * Builds a clean Franco-Belgian dark-fantasy MeshToonMaterial using the grim 4-band gouache ramp,
 * 512px procedural albedo + matching bump map, and optional Fresnel atmospheric rim lighting.
 */
export function getCharMaterial(
  kind: CharTextureKind,
  tintHex: string | number = '#ffffff',
  options?: CharMaterialOptions
): THREE.MeshToonMaterial {
  const repeat = options?.repeat ?? 1;
  const { map, bumpMap, emissiveMap } = getCharTexturePair(kind, repeat);
  const useBump = options?.useBump ?? true;

  const defaultBumpByKind: Record<CharTextureKind, number> = {
    weatheredSkin: 0.014,
    shavedHairBraids: 0.036,
    darkSkaldHair: 0.028,
    wolfFur: 0.055,
    brigandineLeather: 0.044,
    maritimeOilskin: 0.032,
    skaldEmbroidery: 0.034,
    marshPeatCloth: 0.038,
    forgedRunicSteel: 0.042,
    carvedOakWood: 0.04,
  };

  const params: THREE.MeshToonMaterialParameters = {
    color: new THREE.Color(tintHex),
    gradientMap: createToonGradientTexture(),
    map,
    side: options?.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    transparent: options?.transparent ?? false,
    opacity: options?.opacity ?? 1,
    fog: true,
  };

  if (useBump) {
    params.bumpMap = bumpMap;
    params.bumpScale = options?.bumpScale ?? defaultBumpByKind[kind];
  }

  if (options?.useEmissiveMap && emissiveMap) {
    params.emissive = new THREE.Color(options.emissive ?? '#5ef5e8');
    params.emissiveMap = emissiveMap;
    params.emissiveIntensity = options.emissiveIntensity ?? 1.4;
  } else if (options?.emissive !== undefined) {
    params.emissive = new THREE.Color(options.emissive);
    params.emissiveIntensity = options.emissiveIntensity ?? 1.0;
  } else {
    params.emissive = new THREE.Color(0x000000);
    params.emissiveIntensity = 0;
  }

  const mat = new THREE.MeshToonMaterial(params);

  const rimStrength = options?.rimStrength ?? 0.22;
  if (rimStrength > 0.001) {
    const rimCol = new THREE.Color(options?.rimColor ?? '#8398a0');
    const rimPower = options?.rimPower ?? 3.0;

    mat.customProgramCacheKey = () => 'bd-char-toon-rim-v5';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCharRimColor = { value: rimCol };
      shader.uniforms.uCharRimStrength = { value: rimStrength };
      shader.uniforms.uCharRimPower = { value: rimPower };

      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main() {',
          `
          uniform vec3 uCharRimColor;
          uniform float uCharRimStrength;
          uniform float uCharRimPower;
          void main() {
          `
        )
        .replace(
          '#include <dithering_fragment>',
          `
          vec3 charRimV = normalize( vViewPosition );
          vec3 charRimN = normalize( normal );
          float charRimNdv = clamp( dot( charRimN, charRimV ), 0.0, 1.0 );
          float charRimFactor = smoothstep( 0.34, 0.84, pow( 1.0 - charRimNdv, uCharRimPower ) );
          gl_FragColor.rgb += uCharRimColor * charRimFactor * uCharRimStrength;
          #include <dithering_fragment>
          `
        );
    };
  }

  return mat;
}
