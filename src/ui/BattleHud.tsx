import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  Crosshair,
  Flame,
  Gem,
  Music,
  Settings,
  Shield,
  ShieldOff,
  Skull,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from 'lucide-react';
import { CHARACTER_CLASSES } from '../config/classes';
import { RELICS_CATALOG } from '../config/relics';
import { soundEngine } from '../engine/audio/soundEngine';
import { battleController } from '../engine/battle/battleController';
import { useGameStore } from '../state/gameStore';

export const BattleHud: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const classId = useGameStore((s) => s.classId);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const battle = useGameStore((s) => s.battle);
  const relics = useGameStore((s) => s.relics);
  const musicMuted = useGameStore((s) => s.musicMuted);
  const audioMuted = useGameStore((s) => s.audioMuted);

  const selectBattleTarget = useGameStore((s) => s.selectBattleTarget);
  const endBattle = useGameStore((s) => s.endBattle);
  const toggleSettings = useGameStore((s) => s.toggleSettings);
  const toggleMusicMuted = useGameStore((s) => s.toggleMusicMuted);
  const toggleAudioMuted = useGameStore((s) => s.toggleAudioMuted);

  const [skillsOpen, setSkillsOpen] = useState(false);
  const [calloutVisible, setCalloutVisible] = useState(false);
  const resultEnteredAtRef = useRef<number>(0);

  // Reset skill submenu whenever leaving PLAYER_MENU; record timestamp on victory/defeat
  useEffect(() => {
    if (battle.phase !== 'PLAYER_MENU') {
      setSkillsOpen(false);
    }
    if (battle.phase === 'VICTORY' || battle.phase === 'DEFEAT') {
      resultEnteredAtRef.current = performance.now();
    }
  }, [battle.phase]);

  // Auto-fade dramatic callout banner after ~1.8s so it never lingers over HUD/combat
  const calloutSeq = battle.callout?.seq ?? 0;
  useEffect(() => {
    if (!calloutSeq) {
      setCalloutVisible(false);
      return;
    }
    setCalloutVisible(true);
    const timer = window.setTimeout(() => {
      setCalloutVisible(false);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [calloutSeq]);

  const cycleTarget = useCallback(
    (dir: 1 | -1) => {
      const enemies = useGameStore.getState().battle.enemies;
      const aliveIndices = enemies
        .map((e, i) => (e.alive ? i : -1))
        .filter((i) => i >= 0);
      if (aliveIndices.length <= 1) return;

      const cur = useGameStore.getState().battle.selectedTargetIndex;
      const pos = aliveIndices.indexOf(cur);
      const nextPos =
        pos < 0
          ? 0
          : (pos + dir + aliveIndices.length) % aliveIndices.length;
      soundEngine.playUiClick();
      selectBattleTarget(aliveIndices[nextPos]);
    },
    [selectBattleTarget]
  );

  // Keyboard & Mouse bindings for Expedition 33 Battle Mode
  useEffect(() => {
    if (mode !== 'BATTLE') return;

    const onKeyDown = (e: KeyboardEvent) => {
      const state = useGameStore.getState();
      if (state.mode !== 'BATTLE' || state.settingsOpen) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      const b = state.battle;
      const cls = CHARACTER_CLASSES[state.classId];
      const keyLower = e.key.toLowerCase();

      // Victory / Defeat dismiss via Enter or Space (after 450ms grace)
      if (b.phase === 'VICTORY' || b.phase === 'DEFEAT') {
        if (
          !e.repeat &&
          (e.code === 'Enter' || e.code === 'Space') &&
          performance.now() - resultEnteredAtRef.current > 450
        ) {
          e.preventDefault();
          soundEngine.playUiClick();
          endBattle(b.phase === 'VICTORY');
        }
        return;
      }

      // Attack Timing QTE input
      if (b.phase === 'PLAYER_QTE' && b.attackQte?.active) {
        if (!e.repeat && e.code === 'Space') {
          e.preventDefault();
          battleController.triggerAttackQteInput();
        }
        return;
      }

      // Enemy Turn real-time Dodge / Parry inputs
      if (b.phase === 'ENEMY_TELEGRAPH' && b.enemyTelegraph?.active) {
        if (e.repeat) return;
        if (e.code === 'Space') {
          e.preventDefault();
          battleController.triggerDefenseInput('dodge');
        } else if (e.code === 'KeyE' || keyLower === 'e') {
          e.preventDefault();
          battleController.triggerDefenseInput('parry');
        }
        return;
      }

      // Player Menu tactical commands & target switching
      if (b.phase === 'PLAYER_MENU') {
        if (e.repeat) return;

        if (e.code === 'Tab') {
          e.preventDefault();
          cycleTarget(1);
          return;
        }
        if ((e.code === 'KeyA' || e.code === 'KeyQ') && !skillsOpen) {
          e.preventDefault();
          cycleTarget(-1);
          return;
        }
        if (e.code === 'KeyD' || e.code === 'ArrowRight') {
          e.preventDefault();
          cycleTarget(1);
          return;
        }
        if (e.code === 'ArrowLeft') {
          e.preventDefault();
          cycleTarget(-1);
          return;
        }

        if (skillsOpen) {
          if (e.code === 'Escape' || e.code === 'Backspace') {
            e.preventDefault();
            soundEngine.playUiClick();
            setSkillsOpen(false);
            return;
          }
          if (e.code === 'Digit1' || e.code === 'KeyA' || keyLower === 'a') {
            const sk = cls.battleSkills[0];
            if (sk && b.ap >= sk.apCost) {
              e.preventDefault();
              soundEngine.playUiClick();
              setSkillsOpen(false);
              battleController.chooseSkill(sk.id);
            }
            return;
          }
          if (e.code === 'Digit2' || e.code === 'KeyE' || keyLower === 'e') {
            const sk = cls.battleSkills[1];
            if (sk && b.ap >= sk.apCost) {
              e.preventDefault();
              soundEngine.playUiClick();
              setSkillsOpen(false);
              battleController.chooseSkill(sk.id);
            }
            return;
          }
          return;
        }

        // Main command hotkeys
        if (e.code === 'Digit1') {
          e.preventDefault();
          soundEngine.playUiClick();
          battleController.chooseBasicAttack();
        } else if (e.code === 'Digit2' || e.code === 'KeyR' || keyLower === 'r') {
          e.preventDefault();
          soundEngine.playUiClick();
          setSkillsOpen(true);
        } else if (e.code === 'Digit3') {
          e.preventDefault();
          soundEngine.playUiClick();
          battleController.chooseGuardFocus();
        } else if (e.code === 'Digit4') {
          if (b.ap >= 1 && state.hp < state.maxHp) {
            e.preventDefault();
            soundEngine.playUiClick();
            battleController.chooseLanternHeal();
          }
        }
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      const state = useGameStore.getState();
      if (state.mode !== 'BATTLE' || state.settingsOpen) return;
      const b = state.battle;

      const target = e.target as HTMLElement | null;
      if (target?.closest('button')) return;

      if (e.button === 0 && b.phase === 'PLAYER_QTE' && b.attackQte?.active) {
        e.preventDefault();
        battleController.triggerAttackQteInput();
      } else if (
        e.button === 2 &&
        b.phase === 'ENEMY_TELEGRAPH' &&
        b.enemyTelegraph?.active
      ) {
        e.preventDefault();
        battleController.triggerDefenseInput('parry');
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (useGameStore.getState().mode === 'BATTLE') {
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('contextmenu', onContextMenu);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('contextmenu', onContextMenu);
    };
  }, [mode, skillsOpen, cycleTarget, endBattle]);

  if (mode !== 'BATTLE') return null;

  const cls = CHARACTER_CLASSES[classId];
  const hpPct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
  const livingEnemies = battle.enemies.filter((e) => e.alive);
  const canHeal = battle.ap >= 1 && hp < maxHp;
  const letterboxActive = Boolean(battle.letterboxActive);
  const cinematicTitle = battle.cinematicTitle || null;
  const floatingPopups = battle.floatingPopups ?? [];

  const phaseLabel =
    battle.phase === 'INTRO'
      ? 'Début du Duel'
      : battle.phase === 'PLAYER_MENU'
      ? 'Votre Tour'
      : battle.phase === 'PLAYER_QTE'
      ? 'Timing Runique'
      : battle.phase === 'PLAYER_ANIM'
      ? 'Assaut'
      : battle.phase === 'ENEMY_INTRO' || battle.phase === 'ENEMY_TELEGRAPH'
      ? 'Tour Spectral'
      : battle.phase === 'COUNTER_ANIM'
      ? 'Contre-Attaque !'
      : battle.phase === 'VICTORY'
      ? 'Victoire'
      : 'Défaite';

  // Compute collapsing QTE diamond scale
  const qte = battle.attackQte;
  let qteOuterScale = 2.2;
  let qteInSweetSpot = false;
  if (qte && qte.active) {
    const targetPos = Math.max(0.05, qte.targetPos || 0.78);
    if (qte.progress <= targetPos) {
      qteOuterScale = 1 + ((targetPos - qte.progress) / targetPos) * 1.45;
    } else {
      qteOuterScale = Math.max(0.55, 1 - (qte.progress - targetPos) * 1.6);
    }
    qteInSweetSpot = Math.abs(qte.progress - targetPos) <= qte.tolerance;
  }

  // Telegraph helpers (supports Gold Parryable vs. Crimson Unblockable Voile attacks)
  const tele = battle.enemyTelegraph;
  const teleEnemy =
    tele && tele.active ? battle.enemies[tele.enemyIndex] ?? null : null;
  const isCrimsonUnblockable =
    !!tele && tele.active && tele.attackKind === 'crimson_unblockable';
  const teleInParry =
    !!tele &&
    tele.active &&
    !isCrimsonUnblockable &&
    tele.progress >= tele.parryWindowStart &&
    tele.progress <= tele.parryWindowEnd;
  const teleInDodge =
    !!tele &&
    tele.active &&
    tele.progress >= tele.dodgeWindowStart &&
    tele.progress <= tele.dodgeWindowEnd;

  const targetPopupCounters: Record<'hero' | 'enemy0' | 'enemy1', number> = {
    hero: 0,
    enemy0: 0,
    enemy1: 0,
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-3 md:p-5 select-none">
      {/* Inline keyframes for FF7 floating combat popups & gilded title reveal */}
      <style>{`
        @keyframes pabFloatRise {
          0% { opacity: 0; transform: translate(-50%, 14px) scale(0.76); }
          16% { opacity: 1; transform: translate(-50%, -4px) scale(1.12); }
          32% { opacity: 1; transform: translate(-50%, -10px) scale(1.0); }
          80% { opacity: 1; transform: translate(-50%, -26px) scale(1.0); }
          100% { opacity: 0; transform: translate(-50%, -40px) scale(0.95); }
        }
        @keyframes pabTitleReveal {
          0% { opacity: 0; transform: translate(-50%, -8px) scale(0.94); letter-spacing: 0.34em; }
          100% { opacity: 1; transform: translate(-50%, 0) scale(1.0); letter-spacing: 0.24em; }
        }
      `}</style>

      {/* FF7 / EXPEDITION 33 WIDESCREEN CINEMA LETTERBOX BARS */}
      <div
        className={`pointer-events-none fixed inset-x-0 top-0 z-50 bg-[#040608] border-b border-[#c89b4b]/40 transition-all duration-300 ease-out ${
          letterboxActive ? 'h-10 md:h-12 opacity-100' : 'h-0 opacity-0 border-b-0'
        }`}
      />
      <div
        className={`pointer-events-none fixed inset-x-0 bottom-0 z-50 bg-[#040608] border-t border-[#c89b4b]/40 transition-all duration-300 ease-out ${
          letterboxActive ? 'h-10 md:h-12 opacity-100' : 'h-0 opacity-0 border-t-0'
        }`}
      />

      {/* EMBOSSED GILDED SPELL / COUNTER CINEMATIC TITLE BANNER */}
      {cinematicTitle &&
        battle.phase !== 'VICTORY' &&
        battle.phase !== 'DEFEAT' && (
          <div
            key={cinematicTitle}
            className={`pointer-events-none fixed left-1/2 ${
              letterboxActive ? 'top-[54px] md:top-[62px]' : 'top-[174px] md:top-[186px]'
            } z-50 flex flex-col items-center`}
            style={{
              animation: 'pabTitleReveal 0.32s cubic-bezier(0.22, 1, 0.36, 1) forwards',
            }}
          >
            <div className="px-10 md:px-14 py-2 bg-gradient-to-r from-transparent via-[#07090b]/90 to-transparent">
              <div className="flex items-center justify-center gap-2 mb-1">
                <div className="h-[1px] w-14 md:w-24 bg-gradient-to-r from-transparent to-[#c89b4b]/85" />
                <div className="w-2 h-2 rotate-45 bg-[#c89b4b] border border-black shadow-[0_0_8px_rgba(200,155,75,0.75)]" />
                <div className="h-[1px] w-14 md:w-24 bg-gradient-to-l from-transparent to-[#c89b4b]/85" />
              </div>
              <div className="font-serif text-lg md:text-2xl font-extrabold uppercase tracking-[0.24em] text-[#e6c47c] whitespace-nowrap text-center drop-shadow-[0_2px_8px_rgba(0,0,0,0.98)]">
                « {cinematicTitle} »
              </div>
              <div className="mt-1 h-[1px] w-full bg-gradient-to-r from-transparent via-[#c89b4b]/70 to-transparent" />
            </div>
          </div>
        )}

      {/* FLOATING INKED COMBAT NUMBERS & IMPACT POPUPS */}
      {floatingPopups.length > 0 && (
        <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
          {floatingPopups.map((popup) => {
            const stackIdx = targetPopupCounters[popup.target] ?? 0;
            targetPopupCounters[popup.target] = stackIdx + 1;
            const yOffsetPx = stackIdx * 34;

            const anchorStyle: React.CSSProperties =
              popup.target === 'enemy0'
                ? { left: '35%', top: `calc(40% - ${yOffsetPx}px)` }
                : popup.target === 'enemy1'
                ? { left: '65%', top: `calc(40% - ${yOffsetPx}px)` }
                : { left: '24%', bottom: `calc(24% + ${yOffsetPx}px)` };

            const toneClass =
              popup.tone === 'crit'
                ? 'text-3xl md:text-4xl text-[#f3ca70] drop-shadow-[0_0_16px_rgba(243,202,112,0.75),0_3px_0_#050708]'
                : popup.tone === 'break'
                ? 'text-xl md:text-2xl text-[#6ee7dc] drop-shadow-[0_0_14px_rgba(92,203,194,0.75),0_2px_0_#050708]'
                : popup.tone === 'heal'
                ? 'text-2xl md:text-3xl text-[#e7c272] drop-shadow-[0_0_12px_rgba(231,194,114,0.65),0_2px_0_#050708]'
                : popup.tone === 'parry'
                ? 'text-2xl md:text-3xl text-[#f2c86e] drop-shadow-[0_0_18px_rgba(242,200,110,0.85),0_3px_0_#050708]'
                : 'text-2xl md:text-3xl text-[#f0e7d5] drop-shadow-[0_3px_0_#050708]';

            return (
              <div
                key={popup.id}
                className="fixed z-40"
                style={{
                  ...anchorStyle,
                  animation: 'pabFloatRise 1.55s cubic-bezier(0.18, 0.89, 0.32, 1.12) forwards',
                }}
              >
                <div
                  className={`font-serif font-extrabold uppercase tracking-[0.12em] whitespace-nowrap px-2.5 py-0.5 ${
                    popup.tone === 'crit' || popup.tone === 'parry'
                      ? 'bg-[#07090b]/60 border-y border-[#c89b4b]/65'
                      : popup.tone === 'break'
                      ? 'bg-[#07090b]/60 border-y border-[#5ccbc2]/60'
                      : ''
                  } ${toneClass}`}
                >
                  {popup.text}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Darker gothic battle letterbox shading */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-24 bg-gradient-to-b from-[#07090b]/85 to-transparent" />
      <div className="pointer-events-none fixed inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#07090b]/90 to-transparent" />

      {/* TOP BAR: Turn Counter | Enemy & Boss Status Cards | Quick Audio/Settings */}
      <div
        className={`relative z-10 flex items-start justify-between gap-3 transition-all duration-300 ${
          letterboxActive ? 'opacity-20 -translate-y-2 pointer-events-none' : 'opacity-100'
        }`}
      >
        {/* Turn Badge */}
        <div className="pointer-events-auto flex flex-col gap-1">
          <div className="-skew-x-6 px-3.5 py-2 bg-[#0b0e10]/90 border border-[#c89b4b]/55 shadow-[3px_4px_12px_rgba(0,0,0,0.85)]">
            <div className="skew-x-6 flex items-center gap-2.5">
              <Swords className="w-4 h-4 text-[#c89b4b] shrink-0" />
              <div>
                <div className="font-serif text-xs font-extrabold uppercase tracking-[0.2em] text-[#c89b4b] leading-none">
                  Tour {battle.turnNumber}
                </div>
                <div className="text-[11px] font-sans uppercase tracking-wider text-[#dcd3c0]/80 mt-0.5">
                  {phaseLabel}
                </div>
              </div>
            </div>
          </div>
          {battle.isBossEncounter && (
            <div
              className={`px-2 py-0.5 text-[10px] font-sans font-bold uppercase tracking-widest border w-fit flex items-center gap-1 ${
                battle.bossPhase === 2
                  ? 'bg-[#360c0e]/95 border-[#dc2626] text-red-200 animate-pulse shadow-[0_0_12px_rgba(220,38,38,0.5)]'
                  : 'bg-[#17120a]/90 border-[#c89b4b]/60 text-[#e6c47c]'
              }`}
            >
              <Skull className="w-3 h-3" />
              <span>
                {battle.bossPhase === 2 ? 'BOSS · PHASE II' : 'BOSS · PHASE I'}
              </span>
            </div>
          )}
        </div>

        {/* Enemy & Boss Status Cards */}
        <div className="pointer-events-auto flex flex-col items-center gap-1.5 flex-1 max-w-3xl">
          <div className="flex flex-wrap items-stretch justify-center gap-2.5 w-full">
            {battle.enemies.map((enemy, idx) => {
              const isSelected =
                idx === battle.selectedTargetIndex && enemy.alive;
              const isBossCard = Boolean(enemy.isBoss);
              const isBossP2 = isBossCard && battle.bossPhase === 2;
              const enemyHpPct = Math.max(
                0,
                Math.min(100, (enemy.hp / Math.max(1, enemy.maxHp)) * 100)
              );
              const enemyBreakPct = Math.max(
                0,
                Math.min(
                  100,
                  (enemy.breakGauge / Math.max(1, enemy.maxBreak)) * 100
                )
              );

              return (
                <button
                  key={enemy.id}
                  type="button"
                  disabled={!enemy.alive}
                  onClick={() => {
                    if (!enemy.alive) return;
                    soundEngine.playUiClick();
                    selectBattleTarget(idx);
                  }}
                  className={`relative text-left ${
                    isBossCard
                      ? 'min-w-[270px] max-w-[355px] flex-[1.45]'
                      : 'min-w-[205px] max-w-[260px] flex-1'
                  } px-3 py-2 border transition-all duration-150 ${
                    !enemy.alive
                      ? 'bg-[#090c0e]/65 border-[#1e2326] opacity-35 grayscale cursor-default'
                      : isBossP2
                      ? `bg-gradient-to-b from-[#230b0d]/95 to-[#0d0a0c]/95 ${
                          isSelected ? 'border-[#ef4444]' : 'border-[#b91c1c]'
                        } shadow-[0_0_24px_rgba(220,38,38,0.45),4px_4px_12px_rgba(4,6,8,0.95)] -translate-y-0.5`
                      : isSelected
                      ? 'bg-[#0e1215]/95 border-[#c89b4b] shadow-[0_0_18px_rgba(200,155,75,0.25),4px_4px_12px_rgba(4,6,8,0.92)] -translate-y-0.5'
                      : 'bg-[#0b0e10]/90 border-[#2e3538] hover:border-[#767e80] shadow-[3px_3px_10px_rgba(4,6,8,0.85)]'
                  }`}
                >
                  {/* Boss Phase Ribbon */}
                  {isBossCard && enemy.alive && (
                    <div className="flex items-center justify-between gap-2 mb-1 pb-1 border-b border-[#c89b4b]/25">
                      <span
                        className={`text-[9.5px] font-sans font-extrabold uppercase tracking-[0.2em] flex items-center gap-1 ${
                          isBossP2 ? 'text-[#f87171]' : 'text-[#e6c47c]'
                        }`}
                      >
                        <Skull className="w-3 h-3" />
                        {isBossP2
                          ? "BOSS · PHASE II — LE GLAS D'YS"
                          : 'GARDIEN DES ABYSSES · PHASE I'}
                      </span>
                    </div>
                  )}

                  {/* Header row */}
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isSelected && (
                        <Crosshair
                          className={`w-3.5 h-3.5 shrink-0 animate-pulse ${
                            isBossP2 ? 'text-[#f87171]' : 'text-[#c89b4b]'
                          }`}
                        />
                      )}
                      <span
                        className={`font-serif font-bold truncate ${
                          isBossCard ? 'text-[15px] text-[#f0e5d0]' : 'text-sm text-[#e2d9c6]'
                        }`}
                      >
                        {enemy.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!enemy.alive && (
                        <span className="px-1.5 py-0.5 text-[9px] font-sans font-bold uppercase bg-[#1a2024] text-[#a9a08f] border border-black">
                          Banni
                        </span>
                      )}
                      {enemy.alive && enemy.broken && (
                        <span className="px-1.5 py-0.5 text-[9px] font-sans font-extrabold uppercase bg-[#c89b4b] text-[#090c0e] border border-black animate-pulse">
                          BRISÉ !
                        </span>
                      )}
                      {enemy.alive && enemy.markedByVeil && (
                        <span className="px-1.5 py-0.5 text-[9px] font-sans font-extrabold uppercase bg-[#5ccbc2] text-[#090c0e] border border-black">
                          MARQUÉ
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Deep Blood-Crimson HP Bar */}
                  <div className="space-y-0.5 mb-1.5">
                    <div className="flex justify-between text-[10px] font-sans text-[#cfc6b4]/70">
                      <span>Essence</span>
                      <span className="tabular-nums">
                        {Math.max(0, Math.round(enemy.hp))} / {enemy.maxHp}
                      </span>
                    </div>
                    <div
                      className={`${
                        isBossCard ? 'h-3' : 'h-2.5'
                      } w-full bg-[#07090b] border border-[#2d3336] overflow-hidden`}
                    >
                      <div
                        className={`h-full transition-all duration-200 ${
                          isBossP2
                            ? 'bg-gradient-to-r from-[#691014] via-[#b91c1c] to-[#ef4444]'
                            : 'bg-gradient-to-r from-[#4f1111] via-[#7f2020] to-[#a62c28]'
                        }`}
                        style={{ width: `${enemyHpPct}%` }}
                      />
                    </div>
                  </div>

                  {/* Antique-Gold Break Gauge */}
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[9px] font-sans uppercase tracking-wider text-[#c89b4b]/85">
                      <span>Brisure</span>
                      <span className="tabular-nums">
                        {Math.round(enemy.breakGauge)} / {enemy.maxBreak}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-[#07090b] border border-[#2d3336] overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${
                          enemy.broken
                            ? 'bg-[#c89b4b] shadow-[0_0_8px_rgba(200,155,75,0.65)]'
                            : 'bg-gradient-to-r from-[#6c501c] to-[#c89b4b]'
                        }`}
                        style={{ width: `${enemyBreakPct}%` }}
                      />
                    </div>
                  </div>

                  {/* Intent preview */}
                  {enemy.alive && (
                    <div className="mt-1.5 pt-1 border-t border-parchment/10 flex items-center justify-between text-[10px] font-sans text-[#c4bcab]/65">
                      <span className="truncate">
                        {enemy.broken
                          ? 'Étourdi — passe son tour'
                          : enemy.intentName}
                      </span>
                      {!enemy.broken && (
                        <span className="text-[#c89b4b]/90 font-semibold shrink-0 ml-1">
                          {enemy.intentBeats}{' '}
                          {enemy.intentBeats > 1 ? 'coups' : 'coup'}
                        </span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {livingEnemies.length > 1 && battle.phase === 'PLAYER_MENU' && (
            <div className="px-2.5 py-0.5 bg-[#0b0e10]/85 border border-[#3a4144]/70 text-[10px] font-sans text-[#cfc6b4]/70">
              Cliquez un spectre ou pressez{' '}
              <kbd className="text-[#c89b4b] font-bold">Tab</kbd> /{' '}
              <kbd className="text-[#c89b4b] font-bold">Q·D</kbd> pour changer
              de cible
            </div>
          )}
        </div>

        {/* Compact Top-Right Audio & Settings Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleMusicMuted();
            }}
            className="bd-button p-2 bg-[#0b0e10]/90 hover:bg-[#171d20] text-[#dcd3c0]"
            title={
              musicMuted
                ? 'Réactiver la bande-son orchestrale'
                : 'Couper la bande-son orchestrale'
            }
          >
            <Music
              className={`w-4 h-4 ${
                musicMuted ? 'text-red-400/80 opacity-60' : 'text-[#c89b4b]'
              }`}
            />
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleAudioMuted();
            }}
            className="bd-button p-2 bg-[#0b0e10]/90 hover:bg-[#171d20] text-[#dcd3c0]"
            title={audioMuted ? 'Réactiver les effets' : 'Couper les effets'}
          >
            {audioMuted ? (
              <VolumeX className="w-4 h-4 text-red-400/80" />
            ) : (
              <Volume2 className="w-4 h-4 text-[#d5ccb8]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleSettings();
            }}
            className="bd-button p-2 bg-[#0b0e10]/90 hover:bg-[#171d20] text-[#dcd3c0]"
            title="Réglages audio & commandes"
          >
            <Settings className="w-4 h-4 text-[#5ccbc2]" />
          </button>
        </div>
      </div>

      {/* CENTER DRAMATIC CALLOUT BANNER (cleanly below enemy cards, auto-fades, suppressed during QTE/cinematic title/end banner) */}
      {battle.callout &&
        !cinematicTitle &&
        battle.phase !== 'PLAYER_QTE' &&
        battle.phase !== 'VICTORY' &&
        battle.phase !== 'DEFEAT' && (
          <div
            key={battle.callout.seq}
            className={`pointer-events-none fixed left-1/2 top-[186px] md:top-[194px] -translate-x-1/2 z-40 transition-all duration-300 ${
              calloutVisible
                ? 'opacity-100 translate-y-0 scale-100'
                : 'opacity-0 -translate-y-2 scale-95'
            }`}
          >
            <div
              className={`-skew-x-6 px-5 py-1.5 border border-black shadow-[4px_5px_14px_rgba(4,6,8,0.92)] ${
                battle.callout.tone === 'gold'
                  ? 'bg-gradient-to-r from-[#23190b]/95 via-[#3d2b11]/95 to-[#23190b]/95 border-[#c89b4b] text-[#dfb76c] shadow-[0_0_22px_rgba(200,155,75,0.35),4px_5px_14px_#06080a]'
                  : battle.callout.tone === 'cyan'
                  ? 'bg-gradient-to-r from-[#0b1f21]/95 via-[#133538]/95 to-[#0b1f21]/95 border-[#5ccbc2] text-[#86ded6] shadow-[0_0_22px_rgba(92,203,194,0.32),4px_5px_14px_#06080a]'
                  : battle.callout.tone === 'crimson'
                  ? 'bg-gradient-to-r from-[#3b090c]/95 via-[#681115]/95 to-[#3b090c]/95 border-[#ef4444] text-red-100 shadow-[0_0_24px_rgba(220,38,38,0.6),4px_5px_14px_#06080a]'
                  : 'bg-[#0d1114]/95 border-[#5a6366] text-[#dfd6c3]'
              }`}
            >
              <div className="skew-x-6 font-serif text-lg md:text-xl font-extrabold uppercase tracking-[0.15em] whitespace-nowrap drop-shadow-[0_2px_0_rgba(0,0,0,0.95)]">
                {battle.callout.text}
              </div>
            </div>
          </div>
        )}

      {/* COLLAPSING DIAMOND ATTACK TIMING QTE (Expedition 33 style) */}
      {battle.phase === 'PLAYER_QTE' && qte && qte.active && (
        <div
          onClick={() => battleController.triggerAttackQteInput()}
          className="pointer-events-auto fixed inset-0 z-30 flex flex-col items-center justify-center cursor-pointer"
        >
          <div className="relative flex items-center justify-center w-52 h-52">
            <div className="absolute w-32 h-32 rounded-full bg-[#07090b]/65 blur-md" />

            {/* Outer collapsing diamond */}
            <div
              className={`absolute w-24 h-24 rotate-45 border-[3px] transition-colors duration-75 ${
                qteInSweetSpot
                  ? 'border-[#c89b4b] shadow-[0_0_22px_rgba(200,155,75,0.85),inset_0_0_12px_rgba(200,155,75,0.35)]'
                  : 'border-[#5ccbc2]/90 shadow-[0_0_14px_rgba(92,203,194,0.55)]'
              }`}
              style={{
                transform: `rotate(45deg) scale(${qteOuterScale.toFixed(3)})`,
              }}
            />

            {/* Target diamond */}
            <div
              className={`absolute w-24 h-24 rotate-45 border-2 ${
                qteInSweetSpot
                  ? 'border-[#e6dcc8] bg-[#c89b4b]/20 shadow-[0_0_18px_rgba(200,155,75,0.75)]'
                  : 'border-[#d6ccb8]/80 bg-[#090c0e]/45'
              }`}
            >
              <div className="absolute inset-1 border border-black/80" />
            </div>

            <div className="relative z-10 flex flex-col items-center">
              <Zap
                className={`w-6 h-6 ${
                  qteInSweetSpot
                    ? 'text-[#c89b4b] scale-125'
                    : 'text-[#5ccbc2]'
                } transition-transform`}
              />
              <span className="font-serif text-xs font-extrabold uppercase tracking-widest text-[#ebe2cf] drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]">
                ESPACE
              </span>
            </div>
          </div>

          <div className="mt-2 -skew-x-6 px-4 py-1.5 bg-[#0b0e10]/90 border border-[#c89b4b]/65 shadow-[3px_4px_12px_rgba(0,0,0,0.85)]">
            <div className="skew-x-6 flex items-center gap-3 text-xs font-sans">
              <span className="text-[#c89b4b] font-bold uppercase tracking-wider">
                {battle.pendingAction?.label || 'Frappe Runique'}
              </span>
              {qte.totalBeats > 1 && (
                <span className="text-[#5ccbc2] font-semibold">
                  Impact {qte.beatIndex + 1} / {qte.totalBeats}
                </span>
              )}
              <span className="text-[#d6ccb8]/80">
                <kbd className="px-1.5 py-0.5 bg-[#07090b] border border-[#c89b4b]/55 text-[#c89b4b] font-bold">
                  ESPACE
                </kbd>{' '}
                ou <strong>Clic G</strong> à l&apos;alignement
              </span>
            </div>
          </div>
        </div>
      )}

      {/* REAL-TIME DEFENSE TELEGRAPH BAR (Gold Parryable vs. Blazing Crimson Unblockable!) */}
      {battle.phase === 'ENEMY_TELEGRAPH' && tele && tele.active && (
        <div className="pointer-events-auto fixed left-1/2 bottom-28 md:bottom-32 -translate-x-1/2 z-30 w-[92vw] max-w-lg">
          <div
            className={`px-4 py-3.5 border space-y-2.5 transition-colors ${
              isCrimsonUnblockable
                ? 'bg-[#1a080a]/95 border-[#dc2626] shadow-[0_0_32px_rgba(220,38,38,0.55),0_8px_28px_rgba(4,6,8,0.96)]'
                : 'bg-[#0b0e10]/95 border-[#c89b4b]/65 shadow-[0_8px_28px_rgba(4,6,8,0.94)]'
            }`}
          >
            {/* Unmistakable Crimson Unblockable Warning Header */}
            {isCrimsonUnblockable && (
              <div className="flex items-center justify-center gap-2 px-3 py-1 bg-[#dc2626] text-white font-serif text-xs font-extrabold uppercase tracking-[0.16em] border border-black animate-pulse">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>ATTAQUE DU VOILE — ESQUIVEZ [ESPACE] ! (IMPARABLE)</span>
              </div>
            )}

            {/* Attack Header & Beat Pips */}
            <div className="flex items-center justify-between gap-2">
              <div>
                <div
                  className={`text-[10px] font-sans uppercase tracking-[0.2em] font-semibold ${
                    isCrimsonUnblockable ? 'text-[#f87171]' : 'text-[#cf6969]'
                  }`}
                >
                  Assaut de {teleEnemy?.name ?? 'Spectre'}
                </div>
                <div className="font-serif text-base font-bold text-[#e6dcc8] leading-tight">
                  {tele.attackName}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {Array.from({ length: tele.totalBeats }).map((_, i) => {
                  const isCurrent = i === tele.beatIndex;
                  const isDone = i < tele.beatIndex;
                  return (
                    <div
                      key={i}
                      className={`w-3.5 h-3.5 rotate-45 border border-black transition-all ${
                        isDone
                          ? isCrimsonUnblockable
                            ? 'bg-[#ef4444]'
                            : 'bg-[#c89b4b]'
                          : isCurrent
                          ? isCrimsonUnblockable
                            ? 'bg-[#ef4444] scale-115 shadow-[0_0_12px_#ef4444]'
                            : 'bg-[#5ccbc2] scale-110 shadow-[0_0_10px_#5ccbc2]'
                          : 'bg-[#07090b] border-[#4b5255]'
                      }`}
                    />
                  );
                })}
                <span className="ml-1.5 text-xs font-sans font-bold text-[#d5ccb8]/80">
                  Coup {tele.beatIndex + 1}/{tele.totalBeats}
                </span>
              </div>
            </div>

            {/* Sweeping Tension Track */}
            <div
              className={`relative h-6 w-full bg-[#07090b] border overflow-hidden ${
                isCrimsonUnblockable ? 'border-[#dc2626]' : 'border-[#32393c]'
              }`}
            >
              {/* Tension fill up to cursor */}
              <div
                className={`absolute inset-y-0 left-0 ${
                  isCrimsonUnblockable
                    ? 'bg-gradient-to-r from-[#3f0a0d]/70 to-[#dc2626]/70'
                    : 'bg-gradient-to-r from-[#1a2024]/50 to-[#5e1818]/55'
                }`}
                style={{
                  width: `${Math.min(100, Math.max(0, tele.progress * 100))}%`,
                }}
              />

              {/* Dodge Zone (Luminous Cyan — ONLY safe zone on Crimson Unblockable!) */}
              <div
                className={`absolute inset-y-0 border-x-2 transition-colors ${
                  teleInDodge
                    ? 'bg-[#5ccbc2]/55 border-[#e6fcf9] shadow-[0_0_14px_rgba(92,203,194,0.85)]'
                    : isCrimsonUnblockable
                    ? 'bg-[#5ccbc2]/30 border-[#5ccbc2]'
                    : 'bg-[#5ccbc2]/20 border-[#5ccbc2]/55'
                }`}
                style={{
                  left: `${tele.dodgeWindowStart * 100}%`,
                  width: `${Math.max(
                    2,
                    (tele.dodgeWindowEnd - tele.dodgeWindowStart) * 100
                  )}%`,
                }}
              />

              {/* Perfect Parry Sweet Spot (Shown ONLY on Gold Parryable attacks) */}
              {!isCrimsonUnblockable && (
                <div
                  className={`absolute inset-y-0 border-x-2 transition-colors ${
                    teleInParry
                      ? 'bg-[#c89b4b]/75 border-[#ece3d0] shadow-[0_0_14px_rgba(200,155,75,0.85)]'
                      : 'bg-[#c89b4b]/40 border-[#c89b4b]'
                  }`}
                  style={{
                    left: `${tele.parryWindowStart * 100}%`,
                    width: `${Math.max(
                      2,
                      (tele.parryWindowEnd - tele.parryWindowStart) * 100
                    )}%`,
                  }}
                />
              )}

              {/* Sweeping Cursor Needle */}
              <div
                className={`absolute inset-y-0 w-2 -translate-x-1/2 border border-black ${
                  teleInParry
                    ? 'bg-[#f0e6d2] shadow-[0_0_10px_#c89b4b]'
                    : teleInDodge
                    ? 'bg-[#5ccbc2] shadow-[0_0_10px_#5ccbc2]'
                    : isCrimsonUnblockable
                    ? 'bg-[#fca5a5] shadow-[0_0_10px_#dc2626]'
                    : 'bg-[#d8cfbe]/90'
                }`}
                style={{
                  left: `${Math.min(100, Math.max(0, tele.progress * 100))}%`,
                }}
              />
            </div>

            {/* Action Buttons: Dodge (always active) vs. Parry (crossed out on Crimson Unblockable!) */}
            <div className="grid grid-cols-2 gap-2.5 pt-0.5">
              <button
                type="button"
                disabled={tele.beatResolved}
                onClick={() => battleController.triggerDefenseInput('dodge')}
                className={`bd-button px-3 py-2 flex items-center justify-center gap-2 font-sans text-xs font-bold uppercase tracking-wider transition-all ${
                  teleInDodge && !tele.beatResolved
                    ? 'bg-[#5ccbc2] text-[#090c0e] shadow-[0_0_14px_rgba(92,203,194,0.8)]'
                    : isCrimsonUnblockable
                    ? 'bg-[#0e2629] hover:bg-[#14373b] text-[#7de0d8] border-[#5ccbc2] disabled:opacity-50'
                    : 'bg-[#111619] hover:bg-[#1a2226] text-[#5ccbc2] disabled:opacity-50'
                }`}
              >
                <Wind className="w-4 h-4 shrink-0" />
                <span>[ESPACE] Esquive</span>
              </button>

              <button
                type="button"
                disabled={tele.beatResolved || isCrimsonUnblockable}
                onClick={() => battleController.triggerDefenseInput('parry')}
                className={`bd-button px-3 py-2 flex items-center justify-center gap-2 font-sans text-xs font-bold uppercase tracking-wider transition-all ${
                  isCrimsonUnblockable
                    ? 'bg-[#1b0b0c]/70 text-[#b96868]/65 border-[#5c1d1f] line-through opacity-55 cursor-not-allowed'
                    : teleInParry && !tele.beatResolved
                    ? 'bg-[#c89b4b] text-[#090c0e] shadow-[0_0_14px_rgba(200,155,75,0.8)]'
                    : 'bg-[#111619] hover:bg-[#1a2226] text-[#c89b4b] disabled:opacity-50'
                }`}
              >
                {isCrimsonUnblockable ? (
                  <>
                    <ShieldOff className="w-4 h-4 shrink-0" />
                    <span>Parade Imparable</span>
                  </>
                ) : (
                  <>
                    <Shield className="w-4 h-4 shrink-0" />
                    <span>[E / Clic D] Parade</span>
                  </>
                )}
              </button>
            </div>

            <div className="text-center text-[10px] font-sans text-[#c4bcab]/65">
              {tele.beatResolved && tele.beatOutcome ? (
                <span
                  className={`font-bold uppercase tracking-widest ${
                    tele.beatOutcome === 'parry'
                      ? 'text-[#c89b4b]'
                      : tele.beatOutcome === 'dodge'
                      ? 'text-[#5ccbc2]'
                      : 'text-[#f87171]'
                  }`}
                >
                  {tele.beatOutcome === 'parry'
                    ? 'Parade Parfaite !'
                    : tele.beatOutcome === 'dodge'
                    ? 'Esquive réussie !'
                    : 'Impact subi !'}
                </span>
              ) : isCrimsonUnblockable ? (
                <span className="text-[#fca5a5]">
                  L&apos;aura <strong className="text-[#ef4444]">écarlate</strong> brise toute garde —{' '}
                  <strong className="text-[#5ccbc2]">Esquivez [ESPACE]</strong> dans la zone cyan !
                </span>
              ) : (
                <span>
                  Zone <strong className="text-[#5ccbc2]">cyan</strong> :
                  Esquive · Zone{' '}
                  <strong className="text-[#c89b4b]">or ancien</strong> : Parade
                  Parfaite (Contre-Attaque !)
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VICTORY / DEFEAT BANNER */}
      {(battle.phase === 'VICTORY' || battle.phase === 'DEFEAT') && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#06080a]/65 backdrop-blur-[2px] p-4">
          <div className="bd-panel-parchment w-full max-w-md px-6 py-6 text-center space-y-4 border-[#c89b4b]/75">
            <div className="text-[11px] font-sans uppercase tracking-[0.28em] text-[#c89b4b]">
              {battle.phase === 'VICTORY'
                ? battle.isBossEncounter
                  ? "Le Glas d'Ys s'apaise"
                  : 'Le Voile Recule'
                : 'Rappel de la Lanterne'}
            </div>
            <h2
              className={`font-serif text-3xl font-extrabold uppercase tracking-wider ${
                battle.phase === 'VICTORY'
                  ? 'text-[#d8b16a] drop-shadow-[0_2px_0_rgba(0,0,0,0.95)]'
                  : 'text-[#cf6969] drop-shadow-[0_2px_0_rgba(0,0,0,0.95)]'
              }`}
            >
              {battle.phase === 'VICTORY'
                ? battle.isBossEncounter
                  ? 'Sonneur Englouti Vaincu'
                  : 'Victoire sur le Voile'
                : 'Souffle Rompu'}
            </h2>
            <p className="text-sm font-body text-[#ddd4c1]/85 leading-relaxed">
              {battle.phase === 'VICTORY'
                ? battle.isBossEncounter
                  ? "La cloche d'airain s'effondre dans la brume de Crozon. L'Éclat du Menhir pulse désormais dans votre besace."
                  : "Les Spectres de l'Annwn se dissolvent dans la bruine de Crozon. Votre maîtrise du rythme runique a brisé l'emprise d'Ys."
                : "La lueur de votre lanterne repousse l'obscurité au dernier instant. Vous reprenez pied sur la lande bretonne."}
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  endBattle(battle.phase === 'VICTORY');
                }}
                className="bd-button px-6 py-2.5 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-sm uppercase tracking-wider"
              >
                Poursuivre l&apos;exploration
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BOTTOM BAR: Left Player Vitals, Élan & Relics | Right Expedition 33 Angled Command Menu */}
      <div
        className={`relative z-10 flex items-end justify-between gap-4 transition-all duration-300 ${
          letterboxActive ? 'opacity-20 translate-y-2 pointer-events-none' : 'opacity-100'
        }`}
      >
        {/* BOTTOM-LEFT: Player Vitals, Shield, 6 Élan Pips & Earned Relics d'Ys Strip */}
        <div className="pointer-events-auto w-full max-w-[315px] space-y-1.5">
          {/* Miniature Relics d'Ys Strip */}
          {relics.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 pl-1">
              {relics.map((rid) => {
                const def = RELICS_CATALOG[rid];
                return (
                  <span
                    key={rid}
                    title={`${def.name} — ${def.shortEffect}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#12100b]/90 border border-[#c89b4b]/55 text-[10px] font-sans font-semibold text-[#e6c47c] shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
                  >
                    <Gem className="w-2.5 h-2.5 text-[#c89b4b] shrink-0" />
                    <span className="truncate max-w-[130px]">{def.name}</span>
                  </span>
                );
              })}
            </div>
          )}

          <div className="-skew-x-3 px-4 py-3 space-y-2.5 bg-[#0b0e10]/90 border border-[#3e4548] shadow-[4px_5px_14px_rgba(4,6,8,0.9)]">
            <div className="skew-x-3 space-y-2.5">
              {/* Hero Header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-8 h-8 border border-[#4f575a] flex items-center justify-center shrink-0 shadow-[2px_2px_6px_#06080a]"
                    style={{ backgroundColor: cls.colors.cloak }}
                  >
                    <Shield className="w-4 h-4 text-[#e2d9c6]" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-serif text-sm font-bold text-[#e2d9c6] truncate leading-tight">
                      {cls.name}
                    </div>
                    <div className="text-[10px] font-sans uppercase tracking-wider text-[#bfb7a6]/60 truncate">
                      {cls.subtitle}
                    </div>
                  </div>
                </div>

                {/* Shield / Guard Badges */}
                <div className="flex flex-col items-end gap-1 shrink-0">
                  {battle.shieldHp > 0 && (
                    <span className="px-1.5 py-0.5 bg-[#5ccbc2]/15 border border-[#5ccbc2]/70 text-[#5ccbc2] text-[10px] font-sans font-bold uppercase flex items-center gap-1">
                      <Shield className="w-3 h-3" />+{Math.round(battle.shieldHp)}
                    </span>
                  )}
                  {battle.guardActive && (
                    <span className="px-1.5 py-0.5 bg-[#c89b4b]/15 border border-[#c89b4b]/70 text-[#c89b4b] text-[9px] font-sans font-bold uppercase">
                      Garde
                    </span>
                  )}
                </div>
              </div>

              {/* Deep Blood-Crimson Vitalité Bar */}
              <div className="space-y-0.5">
                <div className="flex justify-between text-[10px] font-sans uppercase tracking-wider text-[#cfc6b4]/75">
                  <span>Vitalité</span>
                  <span className="font-bold tabular-nums">
                    {Math.max(0, Math.round(hp))} / {maxHp}
                  </span>
                </div>
                <div className="h-3 w-full bg-[#07090b] border border-[#3a4144] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#4f1111] via-[#832020] to-[#a92e28] transition-all duration-200"
                    style={{ width: `${hpPct}%` }}
                  />
                </div>
              </div>

              {/* 6 Diamond Élan (AP) Pips */}
              <div className="space-y-1.5 pt-0.5">
                <div className="flex items-center justify-between text-[10px] font-sans uppercase tracking-[0.18em]">
                  <span className="text-[#c89b4b] font-bold flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-[#5ccbc2]" />
                    Élan Runique
                  </span>
                  <span className="font-bold text-[#e2d9c6] tabular-nums">
                    {battle.ap} / {battle.maxAp}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 pl-1 py-0.5">
                  {Array.from({ length: battle.maxAp }).map((_, idx) => {
                    const filled = idx < battle.ap;
                    return (
                      <div
                        key={idx}
                        className={`w-4 h-4 rotate-45 border border-black transition-all duration-200 ${
                          filled
                            ? 'bg-gradient-to-br from-[#c89b4b] via-[#b8a56a] to-[#5ccbc2] shadow-[0_0_8px_rgba(92,203,194,0.45)] scale-105'
                            : 'bg-[#090c0e] border-[#3d4447]'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* BOTTOM-RIGHT: Angled Expedition 33 Command Menu */}
        <div className="pointer-events-auto flex flex-col items-end gap-2 min-w-[270px] sm:min-w-[320px]">
          {battle.phase === 'PLAYER_MENU' && !skillsOpen && (
            <div className="flex flex-col items-end gap-2 w-full">
              {/* [1] Basic Attack */}
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  battleController.chooseBasicAttack();
                }}
                className="bd-button group -skew-x-6 w-[290px] sm:w-[315px] px-4 py-2.5 bg-gradient-to-r from-[#0d1114]/95 to-[#161c1f]/95 hover:from-[#1f1911] hover:to-[#2d2316] border-[#c89b4b]/65 text-left"
              >
                <div className="skew-x-6 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-6 bg-[#c89b4b] text-[#090c0e] font-sans font-extrabold text-xs border border-black flex items-center justify-center shrink-0">
                      1
                    </span>
                    <div>
                      <div className="font-serif text-sm font-extrabold uppercase tracking-wider text-[#e2d9c6] group-hover:text-[#dfc083] leading-tight">
                        Attaque
                      </div>
                      <div className="text-[11px] font-sans text-[#c4bcab]/70">
                        +1 Élan · QTE d&apos;impact critique
                      </div>
                    </div>
                  </div>
                  <Swords className="w-4 h-4 text-[#c89b4b] shrink-0" />
                </div>
              </button>

              {/* [2] Compétences Runiques */}
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  setSkillsOpen(true);
                }}
                className="bd-button group -skew-x-6 mr-2 w-[290px] sm:w-[315px] px-4 py-2.5 bg-gradient-to-r from-[#0b1114]/95 to-[#102024]/95 hover:from-[#13262a] hover:to-[#183338] border-[#5ccbc2]/65 text-left"
              >
                <div className="skew-x-6 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 bg-[#5ccbc2] text-[#090c0e] font-sans font-extrabold text-xs border border-black flex items-center justify-center shrink-0">
                      2
                    </span>
                    <div className="min-w-0">
                      <div className="font-serif text-sm font-extrabold uppercase tracking-wider text-[#e2d9c6] group-hover:text-[#86ded6] leading-tight">
                        Compétences Runiques
                      </div>
                      <div className="text-[11px] font-sans text-[#5ccbc2]/80 truncate">
                        {cls.battleSkills.map((sk) => sk.name).join(' · ')}
                      </div>
                    </div>
                  </div>
                  <Sparkles className="w-4 h-4 text-[#5ccbc2] shrink-0" />
                </div>
              </button>

              {/* [3] Garde & Focus */}
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  battleController.chooseGuardFocus();
                }}
                className="bd-button group -skew-x-6 mr-4 w-[290px] sm:w-[315px] px-4 py-2.5 bg-[#0c1013]/95 hover:bg-[#171e22] border-[#424a4d] text-left"
              >
                <div className="skew-x-6 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-6 bg-[#2c3337] text-[#e2d9c6] font-sans font-extrabold text-xs border border-black flex items-center justify-center shrink-0">
                      3
                    </span>
                    <div>
                      <div className="font-serif text-sm font-extrabold uppercase tracking-wider text-[#e2d9c6] group-hover:text-[#c89b4b] leading-tight">
                        Garde &amp; Focus
                      </div>
                      <div className="text-[11px] font-sans text-[#c4bcab]/70">
                        +2 Élan · Défense renforcée
                      </div>
                    </div>
                  </div>
                  <Shield className="w-4 h-4 text-[#b7b0a0] shrink-0" />
                </div>
              </button>

              {/* [4] Lanterne de Soin */}
              <button
                type="button"
                disabled={!canHeal}
                onClick={() => {
                  if (!canHeal) return;
                  soundEngine.playUiClick();
                  battleController.chooseLanternHeal();
                }}
                className={`bd-button group -skew-x-6 mr-6 w-[290px] sm:w-[315px] px-4 py-2.5 text-left ${
                  canHeal
                    ? 'bg-[#0e1112]/95 hover:bg-[#221a10] border-[#c89b4b]/45'
                    : 'bg-[#090c0e]/75 border-[#1e2326] opacity-40 cursor-not-allowed'
                }`}
              >
                <div className="skew-x-6 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-6 bg-[#9b7637] text-[#090c0e] font-sans font-extrabold text-xs border border-black flex items-center justify-center shrink-0">
                      4
                    </span>
                    <div>
                      <div className="font-serif text-sm font-extrabold uppercase tracking-wider text-[#e2d9c6] leading-tight">
                        Lanterne de Soin
                      </div>
                      <div className="text-[11px] font-sans text-[#c4bcab]/70">
                        -1 Élan · Restaure la vitalité
                      </div>
                    </div>
                  </div>
                  <Flame className="w-4 h-4 text-[#c89b4b] shrink-0" />
                </div>
              </button>
            </div>
          )}

          {/* EXPANDED RUNIC SKILLS SUB-MENU */}
          {battle.phase === 'PLAYER_MENU' && skillsOpen && (
            <div className="flex flex-col items-end gap-2 w-full max-w-[360px]">
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="bg-[#0b0e10]/95 border border-[#3d4d50] px-2.5 py-1 shadow-[2px_3px_8px_rgba(4,6,8,0.92)] text-[10px] font-sans uppercase tracking-[0.2em] text-[#5ccbc2] font-bold">
                  Compétences · {cls.name}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    setSkillsOpen(false);
                  }}
                  className="bd-button px-2 py-0.5 bg-[#0e1215] hover:bg-[#1a2125] text-[#d5ccb8]/85 text-[10px] font-sans uppercase flex items-center gap-1"
                >
                  <ChevronLeft className="w-3 h-3" />
                  <span>Retour [Échap]</span>
                </button>
              </div>

              {cls.battleSkills.map((skill, idx) => {
                const affordable = battle.ap >= skill.apCost;
                const hotkeyLabel = idx === 0 ? '1 / A' : '2 / E';
                const targetTag =
                  skill.target === 'all'
                    ? 'Zone'
                    : skill.target === 'self'
                    ? 'Soi'
                    : 'Cible';

                return (
                  <button
                    key={skill.id}
                    type="button"
                    disabled={!affordable}
                    onClick={() => {
                      if (!affordable) return;
                      soundEngine.playUiClick();
                      setSkillsOpen(false);
                      battleController.chooseSkill(skill.id);
                    }}
                    className={`bd-button -skew-x-3 w-full px-4 py-3 text-left transition-all ${
                      affordable
                        ? 'bg-gradient-to-r from-[#0b1013]/95 to-[#102226]/95 hover:from-[#12272c] hover:to-[#18353b] border-[#5ccbc2]/70'
                        : 'bg-[#090c0e]/80 border-[#1e2326] opacity-40 cursor-not-allowed'
                    }`}
                  >
                    <div className="skew-x-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="px-1.5 py-0.5 bg-[#5ccbc2] text-[#090c0e] font-sans font-extrabold text-[10px] border border-black shrink-0">
                            {hotkeyLabel}
                          </span>
                          <span className="font-serif text-sm font-extrabold text-[#e4dbc8] truncate">
                            {skill.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-1.5 py-0.5 bg-[#07090b] border border-[#3d4548] text-[10px] font-sans uppercase text-[#cfc6b4]/75">
                            {targetTag}
                          </span>
                          <span
                            className={`px-2 py-0.5 border border-black font-sans font-extrabold text-[11px] ${
                              affordable
                                ? 'bg-[#c89b4b] text-[#090c0e]'
                                : 'bg-[#401212] text-red-200'
                            }`}
                          >
                            {skill.apCost} Élan
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] font-body text-[#d5ccb8]/80 leading-snug">
                        {skill.description}
                      </p>
                      {skill.qteBeats > 0 && (
                        <div className="text-[10px] font-sans text-[#c89b4b]/85">
                          QTE d&apos;impact : {skill.qteBeats}{' '}
                          {skill.qteBeats > 1 ? 'frappes' : 'frappe'} · Brisure{' '}
                          {skill.breakPower}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Subtle status badge when menu is hidden during animations */}
          {battle.phase !== 'PLAYER_MENU' &&
            battle.phase !== 'VICTORY' &&
            battle.phase !== 'DEFEAT' && (
              <div className="-skew-x-6 px-4 py-2 text-xs font-sans text-[#d5ccb8]/80 bg-[#0b0e10]/90 border border-[#3a4245]">
                <div className="skew-x-6 flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-[#5ccbc2] animate-pulse" />
                  <span>
                    {battle.phase === 'ENEMY_TELEGRAPH'
                      ? isCrimsonUnblockable
                        ? 'ATTAQUE ÉCARLATE — ESQUIVEZ [ESPACE] !'
                        : 'Préparez votre Esquive [ESPACE] ou Parade [E / Clic D] !'
                      : battle.phase === 'PLAYER_QTE'
                      ? 'Pressez [ESPACE] au cœur du losange !'
                      : battle.phase === 'COUNTER_ANIM'
                      ? 'CONTRE-ATTAQUE RUNIQUE !'
                      : 'Résolution en cours…'}
                  </span>
                </div>
              </div>
            )}
        </div>
      </div>
    </div>
  );
};
