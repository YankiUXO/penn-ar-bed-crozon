import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, SlidersHorizontal, Sparkles } from 'lucide-react';
import {
  COMBAT_ACCESSIBILITY_MODES,
  type CombatAccessibilityMode,
  loadCombatAccessibilityMode,
  saveCombatAccessibilityMode,
} from '../config/combatAccessibility';
import { soundEngine } from '../engine/audio/soundEngine';
import { battleController } from '../engine/battle/battleController';
import { useGameStore } from '../state/gameStore';

interface CombatAccessibilityControlProps {
  compact?: boolean;
}

const MODE_BADGES: Record<CombatAccessibilityMode, { badge: string; accent: string }> = {
  standard: { badge: '100%', accent: '#e6c47c' },
  wide_windows: { badge: '+35%', accent: '#5ccbc2' },
  assisted: { badge: '+65%', accent: '#7ef2ea' },
  tactical_auto: { badge: 'AUTO', accent: '#a78bfa' },
};

function applyAccessibilityMode(mode: CombatAccessibilityMode): void {
  saveCombatAccessibilityMode(mode);
  useGameStore.getState().setCombatAccessibilityMode(mode);
  const ctrl = battleController as typeof battleController & {
    setAccessibilityMode?: (nextMode: CombatAccessibilityMode) => void;
  };
  ctrl.setAccessibilityMode?.(mode);
}

export const CombatAccessibilityControl: React.FC<CombatAccessibilityControlProps> = ({
  compact = false,
}) => {
  const storeMode = useGameStore((s) => s.battle.accessibilityMode);
  const [selectedMode, setSelectedMode] = useState<CombatAccessibilityMode>(
    () => storeMode ?? loadCombatAccessibilityMode()
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (storeMode && storeMode !== selectedMode) {
      setSelectedMode(storeMode);
    }
  }, [storeMode, selectedMode]);

  useEffect(() => {
    if (!compact || !menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [compact, menuOpen]);

  const activeMeta =
    COMBAT_ACCESSIBILITY_MODES.find((m) => m.id === selectedMode) ??
    COMBAT_ACCESSIBILITY_MODES[0];
  const activeStyle = MODE_BADGES[activeMeta.id];

  const handleSelect = (mode: CombatAccessibilityMode) => {
    soundEngine.playUiClick();
    setSelectedMode(mode);
    applyAccessibilityMode(mode);
    setMenuOpen(false);
  };

  if (compact) {
    return (
      <div ref={containerRef} className="relative pointer-events-auto">
        <button
          type="button"
          onClick={() => {
            soundEngine.playUiClick();
            setMenuOpen((prev) => !prev);
          }}
          aria-haspopup="listbox"
          aria-expanded={menuOpen}
          title={`Accessibilité QTE : ${activeMeta.label} — ${activeMeta.description}`}
          className="bd-button px-2 py-1 bg-[#0c1013]/95 hover:bg-[#171f24] !border-[#0d1114] text-[10.5px] font-sans font-bold text-[#ece3d0] flex items-center gap-1.5"
        >
          <SlidersHorizontal
            className="w-3 h-3 shrink-0"
            style={{ color: activeStyle.accent }}
          />
          <span className="uppercase tracking-wider text-parchment/70 hidden sm:inline">
            QTE
          </span>
          <span style={{ color: activeStyle.accent }}>{activeMeta.shortLabel}</span>
          <ChevronDown
            className={`w-3 h-3 text-parchment/60 transition-transform ${
              menuOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {menuOpen && (
          <div
            role="listbox"
            aria-label="Mode d'accessibilité QTE"
            className="absolute right-0 mt-1.5 w-[264px] z-50 bd-panel-parchment border-2 border-[#0d1114] p-2 space-y-1 shadow-[4px_5px_0_#06080a]"
          >
            <div className="px-1.5 py-0.5 text-[10px] font-serif font-bold uppercase tracking-[0.14em] text-[#e6c47c] border-b border-[#3a3125]">
              Accessibilité QTE · Sans pénalité
            </div>
            {COMBAT_ACCESSIBILITY_MODES.map((opt) => {
              const isSelected = opt.id === selectedMode;
              const style = MODE_BADGES[opt.id];
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => handleSelect(opt.id)}
                  className={`w-full text-left px-2 py-1.5 border transition-colors ${
                    isSelected
                      ? 'bg-[#13262b] border-[#5ccbc2] text-[#effcf9]'
                      : 'bg-[#0b0e11] hover:bg-[#161c20] border-[#2d363b] text-[#ded5c3]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-sans font-bold">
                    <span className="flex items-center gap-1.5">
                      {isSelected && <Check className="w-3 h-3 text-[#5ccbc2] shrink-0" />}
                      <span>{opt.label}</span>
                    </span>
                    <span
                      className="px-1 py-[1px] text-[9.5px] font-extrabold bg-[#07090b] border border-[#0d1114]"
                      style={{ color: style.accent }}
                    >
                      {style.badge}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] font-sans text-parchment/70 leading-snug">
                    {opt.description}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <section className="pt-4 border-t border-parchment/15 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-sans">
        <span className="uppercase tracking-wider text-[#c89b4b] font-semibold flex items-center gap-1.5">
          <SlidersHorizontal className="w-4 h-4" />
          Accessibilité QTE (Combat)
        </span>
        <span
          className="text-[11px] font-bold px-2 py-0.5 bg-[#0a0d0f] border border-[#343c40]"
          style={{ color: activeStyle.accent }}
        >
          {activeMeta.label}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {COMBAT_ACCESSIBILITY_MODES.map((opt) => {
          const isSelected = opt.id === selectedMode;
          const style = MODE_BADGES[opt.id];
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleSelect(opt.id)}
              className={`bd-button py-2 px-3 text-left transition-colors ${
                isSelected
                  ? 'bg-[#122a2e] !border-[#5ccbc2] text-[#e6fcf9]'
                  : 'bg-[#0c1013] hover:bg-[#171e23] !border-[#353f44] text-[#d6ccb8]/85'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-serif text-xs font-extrabold uppercase tracking-wide">
                  {opt.shortLabel}
                </span>
                <span
                  className="px-1.5 py-[1px] text-[10px] font-sans font-extrabold bg-[#07090b] border border-[#0d1114]"
                  style={{ color: style.accent }}
                >
                  {style.badge}
                </span>
              </div>
              <div className="mt-1 text-[10.5px] font-sans text-parchment/70 leading-snug line-clamp-2">
                {opt.description}
              </div>
            </button>
          );
        })}
      </div>

      <div className="bg-[#0a0d0f] border border-[#343c40] px-3 py-2 flex items-start gap-2 text-[11px] font-sans text-[#dcd2be]/90">
        <Sparkles className="w-3.5 h-3.5 text-[#5ccbc2] shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-[#f2e8d2]">{activeMeta.label} :</span>{' '}
          {activeMeta.description}{' '}
          <span className="text-parchment/60">
            (Indépendant de la difficulté · Zéro pénalité narrative.)
          </span>
        </div>
      </div>
    </section>
  );
};
