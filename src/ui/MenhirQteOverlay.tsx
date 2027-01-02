import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { CHARACTER_CLASSES } from '../config/classes';
import { soundEngine } from '../engine/audio/soundEngine';
import { runtimeState, useGameStore } from '../state/gameStore';

interface RingState {
  radius: number;
  speed: number; // rad/s
  angle: number; // current angle in radians (0 = top notch)
  locked: boolean;
  perfect: boolean;
  glyph: string;
}

const INITIAL_RINGS: Array<{ radius: number; speed: number; glyph: string; startAngle: number }> = [
  { radius: 112, speed: 1.55, glyph: 'ᛟ', startAngle: 2.1 },
  { radius: 82, speed: -2.05, glyph: 'ᛉ', startAngle: 4.2 },
  { radius: 52, speed: 2.55, glyph: 'ᚦ', startAngle: 1.4 },
];

function normalizeAngleDiff(angle: number): number {
  const twoPi = Math.PI * 2;
  let a = ((angle % twoPi) + twoPi) % twoPi;
  if (a > Math.PI) a -= twoPi;
  return Math.abs(a);
}

export const MenhirQteOverlay: React.FC = () => {
  const classId = useGameStore((s) => s.classId);
  const completeMenhirRitual = useGameStore((s) => s.completeMenhirRitual);
  const exitScenePlate = useGameStore((s) => s.exitScenePlate);
  const setMode = useGameStore((s) => s.setMode);

  const cls = CHARACTER_CLASSES[classId];
  const toleranceRad = cls.stats.ritualToleranceRad;
  const perfectToleranceRad = toleranceRad * 0.48;

  const [activeIndex, setActiveIndex] = useState(0);
  const [rings, setRings] = useState<RingState[]>(() =>
    INITIAL_RINGS.map((r) => ({
      radius: r.radius,
      speed: r.speed,
      angle: r.startAngle,
      locked: false,
      perfect: false,
      glyph: r.glyph,
    }))
  );
  const [feedback, setFeedback] = useState<{ text: string; tone: 'cyan' | 'amber' | 'danger' } | null>(
    null
  );
  const [awakenFlash, setAwakenFlash] = useState(false);

  const ringsRef = useRef(rings);
  ringsRef.current = rings;
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const completedRef = useRef(false);

  // Animate rotating runic rings
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      setRings((prev) =>
        prev.map((ring, idx) => {
          if (ring.locked) return ring;
          const mult = idx === activeIndexRef.current ? 1 : 0.35;
          return { ...ring, angle: ring.angle + ring.speed * mult * dt };
        })
      );
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const attemptAlign = useCallback(() => {
    if (completedRef.current) return;
    const idx = activeIndexRef.current;
    const currentRing = ringsRef.current[idx];
    if (!currentRing || currentRing.locked) return;

    const diff = normalizeAngleDiff(currentRing.angle);
    if (diff <= toleranceRad) {
      const isPerfect = diff <= perfectToleranceRad;
      soundEngine.playRuneChime(idx + 1, isPerfect);

      const nextRings = ringsRef.current.map((r, i) =>
        i === idx ? { ...r, angle: 0, locked: true, perfect: isPerfect } : r
      );
      setRings(nextRings);
      setFeedback({
        text: isPerfect
          ? `Sceau ${idx + 1}/3 — Alignement Parfait !`
          : `Sceau ${idx + 1}/3 verrouillé.`,
        tone: isPerfect ? 'cyan' : 'amber',
      });

      if (idx + 1 >= nextRings.length) {
        completedRef.current = true;
        const perfectCount = nextRings.filter((r) => r.perfect).length;
        setAwakenFlash(true);
        soundEngine.playMenhirAwaken();
        window.setTimeout(() => {
          completeMenhirRitual(perfectCount);
        }, 720);
      } else {
        setActiveIndex(idx + 1);
      }
    } else {
      soundEngine.playUiClick();
      setFeedback({
        text: 'Dissonance runique ! Attendez que le glyphe passe dans l’encoche supérieure.',
        tone: 'danger',
      });
    }
  }, [completeMenhirRitual, perfectToleranceRad, toleranceRad]);

  const handleQuit = useCallback(() => {
    if (completedRef.current) return;
    soundEngine.playUiClick();
    runtimeState.activePlateId = null;
    exitScenePlate();
    useGameStore.setState({ activePlateId: null });
    setMode('EXPLORATION_FOOT');
  }, [exitScenePlate, setMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        attemptAlign();
      } else if (e.code === 'Escape') {
        e.preventDefault();
        handleQuit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [attemptAlign, handleQuit]);

  const activeRing = rings[activeIndex];
  const makeToleranceArc = (radius: number, halfAngle: number) => {
    const cx = 150;
    const cy = 150;
    const x1 = cx + Math.sin(-halfAngle) * radius;
    const y1 = cy - Math.cos(-halfAngle) * radius;
    const x2 = cx + Math.sin(halfAngle) * radius;
    const y2 = cy - Math.cos(halfAngle) * radius;
    return `M ${x1} ${y1} A ${radius} ${radius} 0 0 1 ${x2} ${y2}`;
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center md:justify-end bg-[#06080a]/35 p-4 md:pr-10">
      {/* Awakening Cold Sea-Cyan Flash */}
      {awakenFlash && (
        <div className="pointer-events-none fixed inset-0 z-50 bg-[#5ccbc2]/30 animate-pulse" />
      )}

      <div className="bd-panel w-full max-w-md p-5 relative flex flex-col items-center gap-3.5 border-[#3f4a4d]">
        <button
          type="button"
          onClick={handleQuit}
          className="absolute top-3 right-3 px-2 py-1 text-[10.5px] font-sans uppercase tracking-wider text-parchment/75 hover:text-parchment bg-[#0b0e10]/90 border border-[#3a4246] flex items-center gap-1"
        >
          <X className="w-3.5 h-3.5" />
          <span>Échap</span>
        </button>

        <div className="text-center space-y-1 pt-6 px-2">
          <div className="inline-flex items-center gap-1.5 text-[10px] font-sans uppercase tracking-[0.18em] text-[#5ccbc2]">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Rituel du Promontoire de Crozon</span>
          </div>
          <h2 className="font-serif text-xl font-bold text-[#e6dcc8]">
            Alignement des Sceaux du Menhir
          </h2>
          <p className="text-xs text-parchment/75">
            Pressez{' '}
            <kbd className="px-1.5 py-0.5 bg-[#07090b] border border-[#5ccbc2]/45 text-[#5ccbc2] font-sans text-[11px] font-bold">
              ESPACE
            </kbd>{' '}
            lorsque le glyphe passe dans l&apos;encoche supérieure.
          </p>
          {classId === 'ombrier-yeun' && (
            <p className="text-[11px] text-[#78c6a6] font-sans">
              Don de l&apos;Ombrier du Yeun : tolérance runique étendue !
            </p>
          )}
        </div>

        {/* SVG Celtic Triskell & 3 Concentric Weathered Iron / Cyan Rings */}
        <div className="relative w-[276px] h-[276px] flex items-center justify-center">
          <svg viewBox="0 0 300 300" className="w-full h-full overflow-visible">
            <defs>
              <filter id="cyanGlow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="3.2" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Carved dark granite backing disc */}
            <circle
              cx="150"
              cy="150"
              r="130"
              fill="#0c1114"
              stroke="#07090b"
              strokeWidth="4"
            />
            <circle
              cx="150"
              cy="150"
              r="125"
              fill="none"
              stroke="rgba(200,155,75,0.18)"
              strokeDasharray="4 6"
              strokeWidth="1.5"
            />

            {/* Top Alignment Notch Indicator */}
            <path
              d="M 150 12 L 142 26 L 158 26 Z"
              fill="#5ccbc2"
              stroke="#07090b"
              strokeWidth="1.5"
              filter="url(#cyanGlow)"
            />
            <line
              x1="150"
              y1="26"
              x2="150"
              y2="112"
              stroke="rgba(92, 203, 194, 0.25)"
              strokeWidth="1.5"
              strokeDasharray="3 4"
            />

            {/* Tolerance Zone Highlight on Active Ring */}
            {activeRing && !activeRing.locked && (
              <>
                <path
                  d={makeToleranceArc(activeRing.radius, toleranceRad)}
                  fill="none"
                  stroke="rgba(92, 203, 194, 0.42)"
                  strokeWidth="12"
                  strokeLinecap="round"
                />
                <path
                  d={makeToleranceArc(activeRing.radius, perfectToleranceRad)}
                  fill="none"
                  stroke="rgba(200, 155, 75, 0.85)"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
              </>
            )}

            {/* 3 Concentric Stone / Cyan Rings */}
            {rings.map((ring, idx) => {
              const isCurrent = idx === activeIndex && !ring.locked;
              const gx = 150 + Math.sin(ring.angle) * ring.radius;
              const gy = 150 - Math.cos(ring.angle) * ring.radius;

              return (
                <g key={ring.radius}>
                  <circle
                    cx="150"
                    cy="150"
                    r={ring.radius}
                    fill="none"
                    stroke={
                      ring.locked
                        ? '#5ccbc2'
                        : isCurrent
                        ? 'rgba(224,215,196,0.55)'
                        : 'rgba(122,136,142,0.28)'
                    }
                    strokeWidth={isCurrent ? 3 : 2}
                    filter={ring.locked ? 'url(#cyanGlow)' : undefined}
                  />
                  {/* Moving Runic Glyph Node */}
                  <g transform={`translate(${gx}, ${gy})`}>
                    <circle
                      r={isCurrent ? 13 : 10}
                      fill={ring.locked ? '#5ccbc2' : isCurrent ? '#132a2d' : '#141a1e'}
                      stroke={ring.locked ? '#07090b' : isCurrent ? '#5ccbc2' : '#4a565c'}
                      strokeWidth="2.2"
                      filter={isCurrent || ring.locked ? 'url(#cyanGlow)' : undefined}
                    />
                    <text
                      x="0"
                      y="4.5"
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="bold"
                      fill={ring.locked ? '#07090b' : '#e6dcc8'}
                    >
                      {ring.glyph}
                    </text>
                  </g>
                </g>
              );
            })}

            {/* Central Celtic Triskell Emblem */}
            <g
              transform="translate(150, 150)"
              opacity={awakenFlash ? 1 : 0.85}
              filter={awakenFlash ? 'url(#cyanGlow)' : undefined}
            >
              <circle r="24" fill="#090e11" stroke="#5ccbc2" strokeWidth="1.5" strokeOpacity="0.6" />
              {[0, 120, 240].map((deg) => (
                <path
                  key={deg}
                  transform={`rotate(${deg})`}
                  d="M 0 0 C 6 -8, 16 -8, 15 -1 C 14 4, 8 4, 8 -1"
                  fill="none"
                  stroke={awakenFlash ? '#c89b4b' : '#5ccbc2'}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              ))}
              <circle r="3" fill="#5ccbc2" />
            </g>
          </svg>
        </div>

        {/* Status Feedback */}
        <div className="min-h-[22px] text-center">
          {feedback ? (
            <span
              className={`text-xs sm:text-sm font-semibold ${
                feedback.tone === 'cyan'
                  ? 'text-[#6ee7dc]'
                  : feedback.tone === 'amber'
                  ? 'text-[#c89b4b]'
                  : 'text-[#d96c6c]'
              }`}
            >
              {feedback.text}
            </span>
          ) : (
            <span className="text-[11px] font-sans uppercase tracking-widest text-parchment/60">
              Sceau actif : {Math.min(activeIndex + 1, 3)} / 3
            </span>
          )}
        </div>

        {/* Action Button */}
        <button
          type="button"
          onClick={attemptAlign}
          disabled={awakenFlash}
          className="bd-button w-full py-2.5 bg-[#5ccbc2] hover:bg-[#77dcd4] text-[#090c0e] font-serif font-extrabold uppercase tracking-wider text-sm disabled:opacity-60"
        >
          Aligner le Sceau [Espace]
        </button>
      </div>
    </div>
  );
};
