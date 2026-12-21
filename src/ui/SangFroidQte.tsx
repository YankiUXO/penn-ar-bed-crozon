import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, ShieldAlert } from 'lucide-react';
import { CHARACTER_CLASSES } from '../config/classes';
import { soundEngine } from '../engine/audio/soundEngine';
import { eventBus } from '../state/eventBus';
import { useGameStore } from '../state/gameStore';
import { TensionIntent, TensionResult } from '../ai/llmBridge';

interface SangFroidQteProps {
  label: string;
  intent: TensionIntent;
  difficulty: number;
  onResolve: (result: TensionResult) => void;
  onCancel: () => void;
}

const TOTAL_DURATION_SEC = 6.0;

const INTENT_LABELS: Record<TensionIntent, string> = {
  bluff: 'Bluff',
  intimidate: 'Intimidation',
  negotiate: 'Négociation',
};

export const SangFroidQte: React.FC<SangFroidQteProps> = ({
  label,
  intent,
  difficulty,
  onResolve,
  onCancel,
}) => {
  const classId = useGameStore((s) => s.classId);
  const relics = useGameStore((s) => s.relics);
  const cls = CHARACTER_CLASSES[classId];
  const instability = cls.stats.sangFroidInstability;
  const compasBonus = relics.includes('compas_amers') ? 1.25 : 1.0;

  // Half-width of golden calm zone in [-1, 1] scale (wider for Barde-Tisseur / Compas des Amers relic)
  const baseCalm = Math.max(
    0.16,
    Math.min(0.38, 0.34 - (difficulty - 1) * 0.06 - (instability - 0.85) * 0.12)
  );
  const calmHalfWidth = Math.min(0.48, baseCalm * compasBonus);

  const [needle, setNeedle] = useState(0.55); // -1..+1
  const [timeLeft, setTimeLeft] = useState(TOTAL_DURATION_SEC);
  const [resolved, setResolved] = useState<'success' | 'fail' | null>(null);

  const needleRef = useRef(0.55);
  const resolvedRef = useRef(false);
  const startTimeRef = useRef(performance.now());
  const nextBeatRef = useRef(0.7);

  const finalize = useCallback(
    (success: boolean, margin: number) => {
      if (resolvedRef.current) return;
      resolvedRef.current = true;
      setResolved(success ? 'success' : 'fail');
      if (success) {
        soundEngine.playRuneChime(2, true);
      } else {
        soundEngine.playUiClick();
      }
      eventBus.emit('TENSION_RESOLVED', { success, margin, intent });
      window.setTimeout(() => {
        onResolve({ success, margin, intent });
      }, 420);
    },
    [intent, onResolve]
  );

  // Oscillate brass tension needle with organic multi-harmonic chaos scaled by class instability
  useEffect(() => {
    let rafId = 0;
    startTimeRef.current = performance.now();

    const tick = (now: number) => {
      if (resolvedRef.current) return;
      const elapsed = (now - startTimeRef.current) / 1000;
      const remaining = Math.max(0, TOTAL_DURATION_SEC - elapsed);
      setTimeLeft(remaining);

      if (elapsed >= nextBeatRef.current) {
        soundEngine.playHeartbeat();
        nextBeatRef.current = elapsed + Math.max(0.45, 0.95 - elapsed * 0.08);
      }

      if (remaining <= 0) {
        finalize(false, -1);
        return;
      }

      const baseFreq = (1.6 + difficulty * 0.55) * instability;
      const primary = Math.sin(elapsed * baseFreq * 2.1);
      const jitter = Math.sin(elapsed * baseFreq * 4.7 + 1.3) * 0.36 * instability;
      const gust = Math.cos(elapsed * 3.1 * instability) * 0.22;
      const raw = Math.max(-1, Math.min(1, (primary + jitter + gust) / (1 + 0.36 * instability)));

      needleRef.current = raw;
      setNeedle(raw);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [difficulty, finalize, instability]);

  const handleLock = useCallback(() => {
    if (resolvedRef.current) return;
    const dist = Math.abs(needleRef.current);
    const success = dist <= calmHalfWidth;
    const margin = Number((calmHalfWidth - dist).toFixed(2));
    finalize(success, margin);
  }, [calmHalfWidth, finalize]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        handleLock();
      } else if (e.code === 'Escape') {
        e.preventDefault();
        if (!resolvedRef.current) onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleLock, onCancel]);

  // Convert needle [-1, 1] to angle [-65deg, +65deg]
  const needleDeg = needle * 65;
  const calmHalfDeg = calmHalfWidth * 65;

  const arcPoint = (deg: number, r: number) => {
    const rad = (deg * Math.PI) / 180;
    return { x: 160 + Math.sin(rad) * r, y: 124 - Math.cos(rad) * r };
  };

  const leftEdge = arcPoint(-65, 92);
  const rightEdge = arcPoint(65, 92);
  const calmStart = arcPoint(-calmHalfDeg, 92);
  const calmEnd = arcPoint(calmHalfDeg, 92);
  const needleTip = arcPoint(needleDeg, 98);
  const inZone = Math.abs(needle) <= calmHalfWidth;

  return (
    <div className="bd-panel-parchment p-4 border-amberLantern/60 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Flame className="w-4 h-4 text-amberLantern" />
          <span className="font-serif text-sm font-bold uppercase tracking-wider text-amberLantern">
            Épreuve de Sang-Froid · {INTENT_LABELS[intent]}
          </span>
        </div>
        <span className="font-sans text-xs font-semibold text-parchment/80">
          {timeLeft.toFixed(1)}s
        </span>
      </div>

      <p className="text-xs italic text-parchment/85 line-clamp-2">&laquo; {label} &raquo;</p>

      {/* Inked Brass Tension Balance Gauge */}
      <div className="flex flex-col items-center">
        <svg viewBox="0 0 320 135" className="w-full max-w-[300px] h-[112px] overflow-visible">
          {/* Outer dark brass arc */}
          <path
            d={`M ${leftEdge.x} ${leftEdge.y} A 92 92 0 0 1 ${rightEdge.x} ${rightEdge.y}`}
            fill="none"
            stroke="#090c0e"
            strokeWidth="16"
            strokeLinecap="round"
          />
          {/* Tension crimson track */}
          <path
            d={`M ${leftEdge.x} ${leftEdge.y} A 92 92 0 0 1 ${rightEdge.x} ${rightEdge.y}`}
            fill="none"
            stroke="#5a2626"
            strokeWidth="10"
            strokeLinecap="round"
          />
          {/* Golden Calm Zone */}
          <path
            d={`M ${calmStart.x} ${calmStart.y} A 92 92 0 0 1 ${calmEnd.x} ${calmEnd.y}`}
            fill="none"
            stroke={inZone ? '#f6c358' : '#cfa034'}
            strokeWidth="11"
            strokeLinecap="round"
          />
          {/* Center tick */}
          <line x1="160" y1="22" x2="160" y2="38" stroke="#e7dcc8" strokeWidth="2" />

          {/* Oscillating Brass Needle */}
          <line
            x1="160"
            y1="124"
            x2={needleTip.x}
            y2={needleTip.y}
            stroke={
              resolved === 'success'
                ? '#4cf2df'
                : resolved === 'fail'
                ? '#ef4444'
                : inZone
                ? '#f2a93b'
                : '#e7dcc8'
            }
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <circle cx="160" cy="124" r="7" fill="#cfa034" stroke="#090c0e" strokeWidth="2.5" />
        </svg>

        {classId === 'barde-tisseur' && (
          <p className="text-[11px] font-sans text-amberLantern/90 -mt-1">
            Voix du Barde-Tisseur : balancier stabilisé !
          </p>
        )}
      </div>

      {/* Controls */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleLock}
          disabled={resolved !== null}
          className={`bd-button flex-1 py-2.5 font-serif font-bold uppercase tracking-wider text-sm ${
            resolved === 'success'
              ? 'bg-annwnCyan text-granite-950'
              : resolved === 'fail'
              ? 'bg-red-700 text-parchment'
              : 'bg-amberLantern hover:bg-amber-400 text-granite-950'
          }`}
        >
          {resolved === 'success'
            ? 'Sang-Froid Maîtrisé !'
            : resolved === 'fail'
            ? 'Hésitation trahie !'
            : 'Placer sa réplique [Espace]'}
        </button>

        {!resolved && (
          <button
            type="button"
            onClick={onCancel}
            className="bd-button px-3 py-2.5 bg-granite-800 hover:bg-granite-700 text-parchment/80 text-xs font-sans uppercase"
            title="Annuler l'épreuve"
          >
            <ShieldAlert className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
