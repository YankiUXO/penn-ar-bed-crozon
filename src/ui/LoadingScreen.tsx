import React, { useMemo } from 'react';
import { Compass } from 'lucide-react';

export interface LoadingScreenProps {
  /** Normalized progress in 0..100 */
  progress: number;
  /** Current loading phase label shown above the progress bar */
  phaseLabel: string;
  /** Optional secondary subtitle below the phase label */
  subtitle?: string;
  /** Smooth fade-out state once the 3D scene and boot assets are ready */
  fadingOut?: boolean;
}

const BRETON_FLAVOR_LINES = [
  '« Quand la brume d’Iroise étouffe le cri des goélands, le glas d’Ys remonte le chenal de Crozon. »',
  '« Trois pierres gardent le Finistère : le grès de Pen-Hir, la tourbe du Youdig et le quartz de Roc’h Ruz. »',
  '« Nul marin ne double la Passe du Large sans la lanterne du veilleur ni le silence de la chapelle. »',
];

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  progress,
  phaseLabel,
  subtitle,
  fadingOut = false,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  const flavorLine = useMemo(() => {
    const idx = clamped < 35 ? 0 : clamped < 75 ? 1 : 2;
    return BRETON_FLAVOR_LINES[idx];
  }, [clamped]);

  const baseUrl = import.meta.env.BASE_URL || './';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const artUrl = `${normalizedBase}art/cliff-menhir.webp`;

  return (
    <div
      className={`fixed inset-0 z-[70] flex items-center justify-center bg-[#06090b] text-[#ded5c3] select-none overflow-hidden transition-opacity duration-500 ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      aria-live="polite"
      aria-busy={!fadingOut}
    >
      {/* Full-bleed atmospheric BD backdrop */}
      <div
        className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-35 scale-[1.03]"
        style={{ backgroundImage: `url('${artUrl}')` }}
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#06090b]/90 via-[#080d10]/70 to-[#050709]/95" />
      <div className="bd-vignette pointer-events-none absolute inset-0" />

      {/* Center Illustrated Franco-Belgian Inked Frame */}
      <div className="relative z-10 w-full max-w-2xl mx-4 bd-panel-parchment border-[#c89b4b]/55 overflow-hidden shadow-[0_18px_50px_rgba(0,0,0,0.9)]">
        {/* Top gilded hairline */}
        <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#c89b4b] to-transparent" />

        {/* Illustrated Art Plate */}
        <div className="relative h-56 sm:h-64 w-full overflow-hidden border-b border-[#3a342a] bg-[#0a0f12]">
          <img
            src={artUrl}
            alt="Falaises du Finistère et Menhir de Crozon"
            className="w-full h-full object-cover object-center opacity-90"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0d0c0b] via-[#0d0c0b]/35 to-transparent" />
          <div className="absolute inset-0 border-[6px] border-[#07090b]/70 pointer-events-none" />

          {/* Region badge */}
          <div className="absolute top-3 left-4 inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-[#080b0d]/90 border border-[#c89b4b]/55 text-[10px] font-sans uppercase tracking-[0.22em] text-[#e6c47c]">
            <Compass className="w-3 h-3 text-[#c89b4b]" />
            <span>Finistère, XIVe siècle · Crique de Crozon</span>
          </div>

          {/* Title Crest */}
          <div className="absolute bottom-3.5 left-5 right-5">
            <h1 className="font-serif text-2xl sm:text-3xl font-extrabold tracking-[0.07em] text-[#efe6d2] drop-shadow-[0_3px_10px_rgba(0,0,0,0.95)] leading-tight">
              PENN-AR-BED : <span className="text-[#c89b4b]">LE VOILE D&apos;YS</span>
            </h1>
            <p className="mt-1 font-body italic text-xs sm:text-sm text-[#cfc6b4]/85 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
              {flavorLine}
            </p>
          </div>
        </div>

        {/* Live Progress Bar & Phase Label */}
        <div className="px-5 py-4 bg-[#0b0e10]/95 space-y-2.5">
          <div className="flex items-center justify-between gap-3 text-xs font-sans">
            <div className="min-w-0">
              <div className="font-semibold uppercase tracking-[0.14em] text-[#e6c47c] truncate">
                {phaseLabel}
              </div>
              {subtitle && (
                <div className="text-[11px] font-body italic text-[#ded5c3]/65 truncate mt-0.5">
                  {subtitle}
                </div>
              )}
            </div>
            <span className="font-serif text-sm font-bold text-[#7de0d8] tabular-nums shrink-0">
              {clamped}%
            </span>
          </div>

          {/* Inked Progress Bar Track */}
          <div className="relative h-2.5 w-full bg-[#06080a] border border-[#3a4246] overflow-hidden shadow-[inset_0_1px_3px_rgba(0,0,0,0.9)]">
            <div
              className="h-full bg-gradient-to-r from-[#8f6a2d] via-[#c89b4b] to-[#5ccbc2] transition-all duration-200 ease-out"
              style={{ width: `${Math.max(4, clamped)}%` }}
            />
            {/* Subtle ink tick marks */}
            <div className="pointer-events-none absolute inset-0 flex justify-between px-1/4 opacity-25">
              <span className="w-px h-full bg-black ml-[25%]" />
              <span className="w-px h-full bg-black" />
              <span className="w-px h-full bg-black mr-[25%]" />
            </div>
          </div>

          <div className="flex items-center justify-between text-[10px] font-sans uppercase tracking-[0.18em] text-[#ded5c3]/50">
            <span>L&apos;Éveil du Veilleur · V14</span>
            <span>Relief réel du Finistère · 100% hors-ligne</span>
          </div>
        </div>
      </div>
    </div>
  );
};
