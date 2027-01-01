import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Crosshair,
  Flame,
  FlaskConical,
  LogOut,
  Music,
  Settings,
  Shield,
  ShieldCheck,
  Skull,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from 'lucide-react';
import { CHARACTER_CLASSES } from '../config/classes';
import {
  CONSUMABLES_CATALOG,
  LANTERN_HEAL_MAX_CHARGES,
} from '../config/consumables';
import { getDifficultyConfig } from '../config/difficulty';
import { getClassWeaponTitle, getWeaponUpgradeStats } from '../config/forging';
import { AFFLICTIONS_CATALOG, RELICS_CATALOG } from '../config/relics';
import { soundEngine } from '../engine/audio/soundEngine';
import {
  battleController,
  retreatFromBattle,
} from '../engine/battle/battleController';
import {
  subscribeGamepadButtons,
  useInputPrompts,
} from '../engine/input/inputManager';
import { useGameStore } from '../state/gameStore';

export const BattleHud: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const classId = useGameStore((s) => s.classId);
  const difficulty = useGameStore((s) => s.difficulty);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const rank = useGameStore((s) => s.rank);
  const weaponUpgradeTier = useGameStore((s) => s.weaponUpgradeTier);
  const consumables = useGameStore((s) => s.consumables);
  const relics = useGameStore((s) => s.relics);
  const battle = useGameStore((s) => s.battle);
  const activeRoastBuff = useGameStore((s) => s.activeRoastBuff);
  const musicMuted = useGameStore((s) => s.musicMuted);
  const audioMuted = useGameStore((s) => s.audioMuted);

  const selectBattleTarget = useGameStore((s) => s.selectBattleTarget);
  const endBattle = useGameStore((s) => s.endBattle);
  const toggleSettings = useGameStore((s) => s.toggleSettings);
  const toggleMusicMuted = useGameStore((s) => s.toggleMusicMuted);
  const toggleAudioMuted = useGameStore((s) => s.toggleAudioMuted);

  const { glyph, isGamepad } = useInputPrompts();

  const [calloutVisible, setCalloutVisible] = useState(false);
  const resultEnteredAtRef = useRef<number>(0);

  useEffect(() => {
    if (battle.phase === 'VICTORY' || battle.phase === 'DEFEAT') {
      resultEnteredAtRef.current = performance.now();
    }
  }, [battle.phase]);

  // Pump battle state machine while BATTLE_25D is active (paused while Settings is open)
  useEffect(() => {
    if (mode !== 'BATTLE_25D') return;
    let rafId = 0;
    let lastTs = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      if (!useGameStore.getState().settingsOpen) {
        battleController.tickBattle(dt);
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [mode]);

  const calloutSeq = battle.callout?.seq ?? 0;
  useEffect(() => {
    if (!calloutSeq) {
      setCalloutVisible(false);
      return;
    }
    setCalloutVisible(true);
    const timer = window.setTimeout(() => {
      setCalloutVisible(false);
    }, 1500);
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
        pos < 0 ? 0 : (pos + dir + aliveIndices.length) % aliveIndices.length;
      soundEngine.playUiClick();
      selectBattleTarget(aliveIndices[nextPos]);
    },
    [selectBattleTarget]
  );

  // Flat zero-submenu hotkeys: [1] Attaque, [2]/[3]/[4] Compétences, [G] Garde, [L] Lanterne, [C]/[V] Consommables, [F] Retraite
  useEffect(() => {
    if (mode !== 'BATTLE_25D') return;

    const onKeyDown = (e: KeyboardEvent) => {
      const state = useGameStore.getState();
      if (state.mode !== 'BATTLE_25D' || state.settingsOpen) return;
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

      if (b.phase === 'VICTORY' || b.phase === 'DEFEAT') {
        if (
          !e.repeat &&
          (e.code === 'Enter' || e.code === 'Space') &&
          performance.now() - resultEnteredAtRef.current > 350
        ) {
          e.preventDefault();
          soundEngine.playUiClick();
          endBattle(b.phase === 'VICTORY');
        }
        return;
      }

      if (b.phase === 'PLAYER_QTE' && b.attackQte?.active) {
        if (!e.repeat && e.code === 'Space') {
          e.preventDefault();
          battleController.triggerAttackQteInput();
        }
        return;
      }

      if (b.phase === 'ENEMY_TELEGRAPH' && b.enemyTelegraph?.active) {
        if (e.repeat) return;
        if (e.code === 'Space') {
          e.preventDefault();
          battleController.triggerDefenseInput('dodge');
        } else if (e.code === 'KeyE') {
          e.preventDefault();
          battleController.triggerDefenseInput('parry');
        }
        return;
      }

      if (b.phase !== 'PLAYER_MENU' || e.repeat) return;

      if (e.code === 'Tab' || e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        cycleTarget(1);
        return;
      }
      if (e.code === 'ArrowLeft' || e.code === 'KeyQ') {
        e.preventDefault();
        cycleTarget(-1);
        return;
      }

      if (e.code === 'Digit1') {
        e.preventDefault();
        battleController.chooseBasicAttack();
      } else if (e.code === 'Digit2') {
        e.preventDefault();
        if (cls.battleSkills[0]) battleController.chooseSkill(cls.battleSkills[0].id);
      } else if (e.code === 'Digit3') {
        e.preventDefault();
        if (cls.battleSkills[1]) battleController.chooseSkill(cls.battleSkills[1].id);
      } else if (e.code === 'Digit4') {
        e.preventDefault();
        if (cls.battleSkills[2]) battleController.chooseSkill(cls.battleSkills[2].id);
      } else if (e.code === 'KeyG') {
        e.preventDefault();
        battleController.chooseGuardFocus();
      } else if (e.code === 'KeyL') {
        e.preventDefault();
        battleController.chooseLanternHeal();
      } else if (e.code === 'KeyC') {
        e.preventDefault();
        battleController.chooseConsumable('cidre_ker_ys');
      } else if (e.code === 'KeyV') {
        e.preventDefault();
        const alt =
          (state.consumables.sel_iroise ?? 0) > 0
            ? 'sel_iroise'
            : (state.consumables.huile_lanterne ?? 0) > 0
              ? 'huile_lanterne'
              : 'baume_tourbe';
        battleController.chooseConsumable(alt);
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        soundEngine.playUiClick();
        retreatFromBattle();
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      const state = useGameStore.getState();
      if (state.mode !== 'BATTLE_25D' || state.settingsOpen) return;
      const b = state.battle;
      if ((e.target as HTMLElement | null)?.closest('button')) return;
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
      if (useGameStore.getState().mode === 'BATTLE_25D') e.preventDefault();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('contextmenu', onContextMenu);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('contextmenu', onContextMenu);
    };
  }, [mode, cycleTarget, endBattle]);

  useEffect(() => {
    if (mode !== 'BATTLE_25D') return;
    return subscribeGamepadButtons((button) => {
      const state = useGameStore.getState();
      if (state.mode !== 'BATTLE_25D' || state.settingsOpen) return;
      const b = state.battle;
      const cls = CHARACTER_CLASSES[state.classId];

      if (b.phase === 'VICTORY' || b.phase === 'DEFEAT') {
        if (button === 'A' && performance.now() - resultEnteredAtRef.current > 350) {
          soundEngine.playUiClick();
          endBattle(b.phase === 'VICTORY');
        }
        return;
      }
      if (b.phase === 'PLAYER_QTE' && b.attackQte?.active && button === 'A') {
        battleController.triggerAttackQteInput();
        return;
      }
      if (b.phase === 'ENEMY_TELEGRAPH' && b.enemyTelegraph?.active) {
        if (button === 'B') battleController.triggerDefenseInput('dodge');
        else if (button === 'RB') battleController.triggerDefenseInput('parry');
        return;
      }
      if (b.phase !== 'PLAYER_MENU') return;
      if (button === 'DPAD_LEFT') cycleTarget(-1);
      else if (button === 'DPAD_RIGHT') cycleTarget(1);
      else if (button === 'A') battleController.chooseBasicAttack();
      else if (button === 'X' && cls.battleSkills[0])
        battleController.chooseSkill(cls.battleSkills[0].id);
      else if (button === 'Y' && cls.battleSkills[1])
        battleController.chooseSkill(cls.battleSkills[1].id);
      else if (button === 'RB' && cls.battleSkills[2])
        battleController.chooseSkill(cls.battleSkills[2].id);
      else if (button === 'B') battleController.chooseGuardFocus();
      else if (button === 'LB') battleController.chooseLanternHeal();
    });
  }, [mode, cycleTarget, endBattle]);

  if (mode !== 'BATTLE_25D') return null;

  const cls = CHARACTER_CLASSES[classId];
  const hpPct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
  const lanternCharges = battle.lanternHealChargesLeft ?? LANTERN_HEAL_MAX_CHARGES;
  const canLantern = battle.ap >= 1 && hp < maxHp && lanternCharges > 0;
  const weaponStats = getWeaponUpgradeStats(weaponUpgradeTier);
  const weaponTitle = getClassWeaponTitle(classId, weaponUpgradeTier);
  const diffCfg = getDifficultyConfig(difficulty);
  const cidreStock = consumables.cidre_ker_ys ?? 0;
  const altConsumableId =
    (consumables.sel_iroise ?? 0) > 0
      ? 'sel_iroise'
      : (consumables.huile_lanterne ?? 0) > 0
        ? 'huile_lanterne'
        : 'baume_tourbe';
  const altStock = consumables[altConsumableId] ?? 0;
  const altMeta = CONSUMABLES_CATALOG[altConsumableId];

  const qte = battle.attackQte;
  const tele = battle.enemyTelegraph;
  const isCrimson = Boolean(tele?.active && tele.attackKind === 'crimson_unblockable');
  const teleInParry = Boolean(
    tele?.active &&
      !isCrimson &&
      tele.progress >= tele.parryWindowStart &&
      tele.progress <= tele.parryWindowEnd
  );
  const teleInDodge = Boolean(
    tele?.active &&
      tele.progress >= tele.dodgeWindowStart &&
      tele.progress <= tele.dodgeWindowEnd
  );

  const enemyCount = battle.enemies.length;
  const targetPopupCounters: Record<'hero' | 'enemy0' | 'enemy1' | 'enemy2', number> = {
    hero: 0,
    enemy0: 0,
    enemy1: 0,
    enemy2: 0,
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-2.5 md:p-3.5 select-none overflow-hidden">
      <style>{`
        @keyframes pabFloatRise {
          0% { opacity: 0; transform: translate(-50%, 10px) scale(0.8); }
          18% { opacity: 1; transform: translate(-50%, -6px) scale(1.1); }
          80% { opacity: 1; transform: translate(-50%, -22px) scale(1.0); }
          100% { opacity: 0; transform: translate(-50%, -36px) scale(0.95); }
        }
      `}</style>

      {/* Subtle Letterbox during skill/counter cinematics */}
      <div
        className={`pointer-events-none fixed inset-x-0 top-0 z-40 bg-[#040608] border-b border-[#c89b4b]/40 transition-all duration-200 ${
          battle.letterboxActive ? 'h-8 opacity-100' : 'h-0 opacity-0 border-b-0'
        }`}
      />
      <div
        className={`pointer-events-none fixed inset-x-0 bottom-0 z-40 bg-[#040608] border-t border-[#c89b4b]/40 transition-all duration-200 ${
          battle.letterboxActive ? 'h-8 opacity-100' : 'h-0 opacity-0 border-t-0'
        }`}
      />

      {/* Floating Damage & Break-Chain Popups */}
      {battle.floatingPopups.length > 0 && (
        <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
          {battle.floatingPopups.map((popup) => {
            const stackIdx = targetPopupCounters[popup.target] ?? 0;
            targetPopupCounters[popup.target] = stackIdx + 1;
            const yOffset = stackIdx * 28;
            const pos: React.CSSProperties =
              popup.target === 'enemy0'
                ? {
                    left: enemyCount <= 1 ? '66%' : enemyCount === 2 ? '58%' : '52%',
                    top: `calc(38% - ${yOffset}px)`,
                  }
                : popup.target === 'enemy1'
                  ? {
                      left: enemyCount === 2 ? '78%' : '68%',
                      top: `calc(38% - ${yOffset}px)`,
                    }
                  : popup.target === 'enemy2'
                    ? { left: '84%', top: `calc(38% - ${yOffset}px)` }
                    : { left: '24%', bottom: `calc(24% + ${yOffset}px)` };
            const tone =
              popup.tone === 'crit'
                ? 'text-2xl text-[#ffd97d]'
                : popup.tone === 'break'
                  ? 'text-lg text-[#7ef2ea]'
                  : popup.tone === 'heal'
                    ? 'text-xl text-[#a7f3d0]'
                    : popup.tone === 'parry'
                      ? 'text-2xl text-[#f2c86e]'
                      : 'text-xl text-[#f0e7d5]';
            return (
              <div
                key={popup.id}
                className="fixed z-40 font-serif font-extrabold uppercase tracking-wider whitespace-nowrap drop-shadow-[0_3px_0_#050708]"
                style={{
                  ...pos,
                  animation: 'pabFloatRise 1.25s cubic-bezier(0.2, 0.9, 0.3, 1.1) forwards',
                }}
              >
                <span className={tone}>{popup.text}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* TOP BAR: Compact Encounter Header + Roast Pill + 1-3 Enemy Cards */}
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          {/* Left Meta */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
            <div className="bd-panel px-2.5 py-1 flex items-center gap-2 text-[11px] font-sans">
              <span className="font-serif font-bold uppercase tracking-wider text-[#e6c47c]">
                Tour {battle.turnNumber}
              </span>
              <span className="text-parchment/40">·</span>
              <span className="text-[#9ce3dc] uppercase text-[10px]">
                {battle.plateId === 'sea_battle'
                  ? 'En mer'
                  : battle.plateId === 'pen_hir_combat'
                    ? 'Pen-Hir'
                    : 'Dolmen'}
              </span>
              <span className="px-1.5 py-[1px] bg-[#0b0e10] border border-[#3a4348] text-[9.5px] text-parchment/75">
                {diffCfg.label}
              </span>
            </div>

            {activeRoastBuff && (
              <span
                className={`px-2 py-1 border text-[10px] font-sans font-extrabold uppercase tracking-wider inline-flex items-center gap-1 ${
                  activeRoastBuff === 'verbe_tranchant'
                    ? 'bg-[#21190a]/95 border-[#e6c47c] text-[#f5d88f]'
                    : 'bg-[#2e1214]/95 border-[#e05252] text-[#fca5a5]'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                {activeRoastBuff === 'verbe_tranchant'
                  ? 'Verbe Tranchant (+1 PA T1)'
                  : 'Risée du Port (-1 PA T1)'}
              </span>
            )}
          </div>

          {/* Right Quick Audio / Settings */}
          <div className="pointer-events-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                toggleMusicMuted();
              }}
              className="bd-button p-1.5 bg-[#0c1013]/90 text-parchment/80"
              title={musicMuted ? 'Activer musique' : 'Couper musique'}
            >
              <Music className={`w-3.5 h-3.5 ${musicMuted ? 'text-red-400' : 'text-[#c89b4b]'}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                toggleAudioMuted();
              }}
              className="bd-button p-1.5 bg-[#0c1013]/90 text-parchment/80"
              title={audioMuted ? 'Activer effets' : 'Couper effets'}
            >
              {audioMuted ? (
                <VolumeX className="w-3.5 h-3.5 text-red-400" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-[#5ccbc2]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                toggleSettings(true);
              }}
              className="bd-button p-1.5 bg-[#0c1013]/90 text-parchment/80"
              title="Options"
            >
              <Settings className="w-3.5 h-3.5 text-[#e6dcc8]" />
            </button>
          </div>
        </div>

        {/* Compact 1-3 Enemy Cards Row */}
        <div className="flex flex-wrap justify-center gap-2">
          {battle.enemies.map((enemy, idx) => {
            const isSelected = idx === battle.selectedTargetIndex && enemy.alive;
            const eHpPct = Math.max(0, Math.min(100, (enemy.hp / Math.max(1, enemy.maxHp)) * 100));
            const eBreakPct = Math.max(
              0,
              Math.min(100, (enemy.breakGauge / Math.max(1, enemy.maxBreak)) * 100)
            );
            return (
              <button
                key={enemy.id}
                type="button"
                disabled={!enemy.alive}
                onClick={() => {
                  if (enemy.alive) {
                    soundEngine.playUiClick();
                    selectBattleTarget(idx);
                  }
                }}
                className={`pointer-events-auto text-left px-2.5 py-1.5 border transition-all min-w-[180px] max-w-[260px] flex-1 ${
                  !enemy.alive
                    ? 'bg-[#090c0e]/50 border-[#23292d] opacity-40'
                    : isSelected
                      ? 'bg-[#121619]/95 border-[#e6c47c] ring-1 ring-[#e6c47c]/65 shadow-[0_0_14px_rgba(230,196,124,0.22)]'
                      : 'bg-[#0b0e11]/90 border-[#343e44] hover:border-[#6a777e]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 text-[11px]">
                  <span className="font-serif font-bold text-[#ece3d0] truncate flex items-center gap-1">
                    {isSelected && <Crosshair className="w-3 h-3 text-[#e6c47c] shrink-0" />}
                    <span className="truncate">{enemy.name}</span>
                  </span>
                  <span className="text-[10px] font-sans font-bold text-parchment/75 tabular-nums shrink-0">
                    {enemy.hp}/{enemy.maxHp}
                  </span>
                </div>

                {/* HP */}
                <div className="h-1.5 w-full bg-[#06080a] border border-black mt-1 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      enemy.isBoss ? 'bg-[#b91c1c]' : 'bg-[#a33030]'
                    }`}
                    style={{ width: `${eHpPct}%` }}
                  />
                </div>
                {/* Break Gauge */}
                <div className="h-1 w-full bg-[#06080a] border border-black mt-0.5 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      enemy.broken ? 'bg-[#f2c86e]' : 'bg-[#5ccbc2]'
                    }`}
                    style={{ width: `${enemy.broken ? 100 : eBreakPct}%` }}
                  />
                </div>

                <div className="mt-1 flex items-center justify-between gap-1 text-[9.5px] font-sans">
                  <span className="text-parchment/65 truncate">
                    {enemy.broken
                      ? 'BRISÉ (Tour passé)'
                      : `${enemy.intentName}${enemy.intentBeats > 1 ? ` ×${enemy.intentBeats}` : ''}`}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {enemy.shieldHp > 0 && (
                      <span className="px-1 bg-[#10262b] border border-[#5ccbc2]/60 text-[#7ef2ea]">
                        +{enemy.shieldHp}
                      </span>
                    )}
                    {enemy.armorActive && (
                      <span className="px-1 bg-[#261c0d] border border-[#c89b4b]/60 text-[#f2d68d]">
                        Armure
                      </span>
                    )}
                    {enemy.markedByVeil && (
                      <span className="px-1 bg-[#26132b] border border-[#a78bfa]/65 text-[#d8b4fe]">
                        Marqué
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* CENTER DYNAMIC BAND: Callout + Attack QTE + Enemy Defense Telegraph + Victory/Defeat */}
      <div className="flex flex-col items-center justify-center gap-2 my-auto">
        {calloutVisible && battle.callout && battle.phase !== 'VICTORY' && battle.phase !== 'DEFEAT' && (
          <div
            key={battle.callout.seq}
            className={`px-5 py-1 border-y font-serif text-sm md:text-base font-extrabold uppercase tracking-[0.18em] bg-[#07090b]/85 ${
              battle.callout.tone === 'gold'
                ? 'border-[#e6c47c] text-[#f5d88f]'
                : battle.callout.tone === 'crimson'
                  ? 'border-[#e05252] text-[#fca5a5]'
                  : battle.callout.tone === 'cyan'
                    ? 'border-[#5ccbc2] text-[#98f5eb]'
                    : 'border-[#5c676d] text-[#d6ccb8]'
            }`}
          >
            {battle.callout.text}
          </div>
        )}

        {/* Attack QTE Timing Bar */}
        {battle.phase === 'PLAYER_QTE' && qte?.active && (
          <div className="pointer-events-auto bd-panel-parchment px-4 py-2.5 w-[320px] sm:w-[380px] space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-sans">
              <span className="font-serif font-bold uppercase text-[#e6c47c]">
                Frappe {qte.beatIndex + 1}/{qte.totalBeats}
              </span>
              <span className="text-[#9ce3dc] font-bold">
                [{isGamepad ? 'A' : 'Espace / Clic G'}]
              </span>
            </div>
            <div className="relative h-4 bg-[#07090b] border border-[#3e484d] overflow-hidden">
              <div
                className="absolute inset-y-0 bg-[#5ccbc2]/30 border-x border-[#5ccbc2]/70"
                style={{
                  left: `${Math.max(0, (qte.targetPos - qte.tolerance * 1.5) * 100)}%`,
                  width: `${Math.min(100, qte.tolerance * 3.0 * 100)}%`,
                }}
              />
              <div
                className="absolute inset-y-0 bg-[#f2c86e]/65 border-x border-[#ffd97d]"
                style={{
                  left: `${Math.max(0, (qte.targetPos - qte.tolerance * 0.72) * 100)}%`,
                  width: `${Math.min(100, qte.tolerance * 1.44 * 100)}%`,
                }}
              />
              <div
                className="absolute inset-y-0 w-1.5 bg-white shadow-[0_0_8px_#fff]"
                style={{ left: `${qte.progress * 100}%`, transform: 'translateX(-50%)' }}
              />
            </div>
          </div>
        )}

        {/* Enemy Telegraph Defense Bar */}
        {battle.phase === 'ENEMY_TELEGRAPH' && tele?.active && (
          <div className="pointer-events-auto bd-panel px-4 py-2.5 w-[340px] sm:w-[410px] space-y-1.5 border-[#e05252]/75">
            <div className="flex items-center justify-between text-[11px] font-sans">
              <span
                className={`font-serif font-bold uppercase ${
                  isCrimson ? 'text-[#fca5a5]' : 'text-[#f2d68d]'
                }`}
              >
                {tele.attackName} · {tele.beatIndex + 1}/{tele.totalBeats}
              </span>
              <span className="text-[10px] text-parchment/75">
                {isCrimson
                  ? `[${isGamepad ? 'B' : 'Espace'}] Esquive !`
                  : `[${isGamepad ? 'RB' : 'E / Clic D'}] Parer · [${isGamepad ? 'B' : 'Espace'}] Esquive`}
              </span>
            </div>
            <div className="relative h-4 bg-[#07090b] border border-[#3e484d] overflow-hidden">
              <div
                className={`absolute inset-y-0 ${
                  teleInDodge ? 'bg-[#5ccbc2]/55' : 'bg-[#5ccbc2]/25'
                } border-x border-[#5ccbc2]/70`}
                style={{
                  left: `${tele.dodgeWindowStart * 100}%`,
                  width: `${Math.max(4, (tele.dodgeWindowEnd - tele.dodgeWindowStart) * 100)}%`,
                }}
              />
              {!isCrimson && (
                <div
                  className={`absolute inset-y-0 ${
                    teleInParry ? 'bg-[#f5d88f]/90' : 'bg-[#e6c47c]/55'
                  } border-x border-[#ffd97d]`}
                  style={{
                    left: `${tele.parryWindowStart * 100}%`,
                    width: `${Math.max(3, (tele.parryWindowEnd - tele.parryWindowStart) * 100)}%`,
                  }}
                />
              )}
              <div
                className={`absolute inset-y-0 w-1.5 ${
                  tele.feintStutterActive
                    ? 'bg-amber-300'
                    : isCrimson
                      ? 'bg-[#ef4444]'
                      : 'bg-white'
                } shadow-[0_0_8px_#fff]`}
                style={{ left: `${tele.progress * 100}%`, transform: 'translateX(-50%)' }}
              />
            </div>
          </div>
        )}

        {/* Victory / Defeat Inline Card */}
        {(battle.phase === 'VICTORY' || battle.phase === 'DEFEAT') && (
          <div className="pointer-events-auto bd-panel-parchment px-6 py-4 max-w-md w-full text-center space-y-2.5 border-[#e6c47c]">
            <div className="flex items-center justify-center gap-2 font-serif text-xl font-extrabold uppercase tracking-wider">
              {battle.phase === 'VICTORY' ? (
                <>
                  <Award className="w-6 h-6 text-[#f2c86e]" />
                  <span className="text-[#f2d68d]">Victoire !</span>
                </>
              ) : (
                <>
                  <Skull className="w-6 h-6 text-[#e05252]" />
                  <span className="text-[#fca5a5]">Naufrage du Veilleur</span>
                </>
              )}
            </div>
            {battle.phase === 'VICTORY' && battle.lastVictoryRewards && (
              <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-sans">
                <span className="px-2 py-0.5 bg-[#1c160b] border border-[#c89b4b]/60 text-[#f2d68d]">
                  +{battle.lastVictoryRewards.xpGained} XP
                </span>
                {(battle.lastVictoryRewards.essenceYsGained ?? 0) > 0 && (
                  <span className="px-2 py-0.5 bg-[#0e2326] border border-[#5ccbc2]/60 text-[#9ce3dc]">
                    +{battle.lastVictoryRewards.essenceYsGained} Essence en cale
                  </span>
                )}
                {(battle.waysideSiteId === 'pen_hir_seal' ||
                  (battle.encounterKind === 'pen_hir' && !battle.waysideSiteId)) &&
                  !relics.includes('ecaille_pen_hir') && (
                    <span className="px-2 py-0.5 bg-[#21190c] border border-[#e6c47c]/75 text-[#ffd97d] font-bold">
                      Relique : {RELICS_CATALOG.ecaille_pen_hir.name}
                    </span>
                  )}
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                endBattle(battle.phase === 'VICTORY');
              }}
              className="bd-button px-5 py-2 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-xs uppercase tracking-wider"
            >
              {battle.phase === 'VICTORY' ? 'Continuer [Entrée]' : 'Retour à la grève [Entrée]'}
            </button>
          </div>
        )}
      </div>

      {/* BOTTOM STRIP: Target hint above bar + Compact Hero Vitals + Flat Zero-Submenu Command Bar */}
      <div className="pointer-events-auto flex flex-col gap-1.5">
        {battle.enemies.filter((e) => e.alive).length > 1 && battle.phase === 'PLAYER_MENU' && (
          <div className="pointer-events-none flex justify-center">
            <span className="bg-slate-950/75 border border-slate-700/60 px-2.5 py-0.5 rounded text-[10px] font-sans text-parchment/85 shadow-[0_2px_6px_rgba(0,0,0,0.65)]">
              {glyph('target_prev')} / {glyph('target_next')} Changer de cible
            </span>
          </div>
        )}

        <div className="flex flex-col lg:flex-row items-stretch lg:items-end gap-2">
          {/* Hero Vitals Compact */}
          <div className="bd-panel-parchment px-2.5 py-2 lg:w-[228px] shrink-0 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-serif text-xs font-bold text-[#f0e6d2] truncate">
                  {cls.name}{' '}
                  <span className="text-[#c89b4b] font-sans text-[10px]">R{rank}</span>
                </div>
                <div className="text-[9.5px] font-sans text-parchment/60 truncate">
                  {weaponTitle}
                  {weaponStats.atkMultiplierBonus > 0
                    ? ` (+${Math.round(weaponStats.atkMultiplierBonus * 100)}%)`
                    : ''}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Zap className="w-3.5 h-3.5 text-[#f2c86e]" />
                <span className="font-serif text-sm font-extrabold text-[#f5d88f] tabular-nums">
                  {battle.ap}/{battle.maxAp}
                </span>
              </div>
            </div>

            {/* HP Bar */}
            <div className="space-y-0.5">
              <div className="relative h-2.5 bg-[#07090b] border border-black overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#7f1d1d] to-[#c94a4a] transition-all duration-150"
                  style={{ width: `${hpPct}%` }}
                />
                <span className="absolute inset-0 flex items-center justify-center text-[9.5px] font-sans font-bold text-white drop-shadow-[0_1px_1px_#000] tabular-nums">
                  {Math.round(hp)} / {maxHp} PV
                </span>
              </div>
            </div>

            {/* AP Pips + Shield + Afflictions */}
            <div className="flex items-center justify-between gap-1 text-[9.5px] font-sans">
              <div className="flex items-center gap-1">
                {Array.from({ length: battle.maxAp }).map((_, i) => (
                  <span
                    key={i}
                    className={`w-2.5 h-2 rotate-45 border border-black ${
                      i < battle.ap ? 'bg-[#f2c86e]' : 'bg-[#1a1f24]'
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1">
                {battle.shieldHp > 0 && (
                  <span className="px-1 bg-[#10262b] border border-[#5ccbc2]/60 text-[#7ef2ea] inline-flex items-center gap-0.5">
                    <ShieldCheck className="w-2.5 h-2.5" />
                    {battle.shieldHp}
                  </span>
                )}
                {battle.playerAfflictions.map((af) => (
                  <span
                    key={af}
                    className="px-1 bg-[#2f1214] border border-[#d95b5b]/60 text-[#fca5a5] inline-flex items-center gap-0.5"
                    title={AFFLICTIONS_CATALOG[af].name}
                  >
                    <AlertTriangle className="w-2.5 h-2.5" />
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Flat Zero-Submenu Command Bar */}
          <div className="bd-panel p-1.5 flex-1 grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-[0.9fr_1.45fr_1.45fr_1.55fr_0.82fr_0.88fr_0.78fr_0.78fr_0.84fr] gap-1 items-stretch">
            {/* [1] Basic Attack */}
            <button
              type="button"
              disabled={battle.phase !== 'PLAYER_MENU'}
              onClick={() => battleController.chooseBasicAttack()}
              className="bd-button px-2 py-1.5 bg-[#1b150c] hover:bg-[#2a2010] border-[#c89b4b]/75 text-left disabled:opacity-40 flex flex-col justify-between min-h-[52px]"
            >
              <div className="flex items-center justify-between text-[9px] font-sans font-bold text-[#e6c47c]">
                <span>[1]</span>
                <span>+1 PA</span>
              </div>
              <div className="font-serif text-[10.5px] font-bold text-[#f2e8d2] leading-tight flex items-center gap-1 whitespace-nowrap">
                <Swords className="w-3 h-3 text-[#c89b4b] shrink-0" />
                <span>Attaque</span>
              </div>
            </button>

            {/* [2] [3] [4] Direct Class Skills — generous width, crisp wrap, zero ellipsis */}
            {cls.battleSkills.map((sk, idx) => {
              const locked = rank < (sk.unlockRank ?? 1);
              const noAp = battle.ap < sk.apCost;
              const disabled = battle.phase !== 'PLAYER_MENU' || locked || noAp;
              return (
                <button
                  key={sk.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => battleController.chooseSkill(sk.id)}
                  title={sk.description}
                  className={`bd-button px-2 py-1.5 text-left disabled:opacity-40 flex flex-col justify-between min-h-[52px] ${
                    locked
                      ? 'bg-[#0e1114] border-[#2d353a]'
                      : 'bg-[#0d1f23] hover:bg-[#143036] border-[#5ccbc2]/65'
                  }`}
                >
                  <div className="flex items-center justify-between text-[9px] font-sans font-bold">
                    <span className="text-[#9ce3dc]">[{idx + 2}]</span>
                    <span className="text-[#f2c86e]">
                      {locked ? `R${sk.unlockRank}` : `${sk.apCost} PA`}
                    </span>
                  </div>
                  <div className="font-serif text-[10px] font-bold text-[#e8f7f5] leading-tight whitespace-normal">
                    {sk.name}
                  </div>
                </button>
              );
            })}

            {/* [G] Guard */}
            <button
              type="button"
              disabled={battle.phase !== 'PLAYER_MENU'}
              onClick={() => battleController.chooseGuardFocus()}
              className="bd-button px-1.5 py-1.5 bg-[#12191e] hover:bg-[#1b262e] border-[#64748b]/70 text-left disabled:opacity-40 flex flex-col justify-between min-h-[52px]"
            >
              <div className="flex items-center justify-between text-[9px] font-sans font-bold text-[#94a3b8]">
                <span>[G]</span>
                <span className="text-[#7ef2ea]">+2 PA</span>
              </div>
              <div className="font-serif text-[10.5px] font-bold text-[#e6dcc8] flex items-center gap-1 whitespace-nowrap">
                <Shield className="w-3 h-3 text-[#94a3b8] shrink-0" />
                <span>Garde</span>
              </div>
            </button>

            {/* [L] Lantern */}
            <button
              type="button"
              disabled={battle.phase !== 'PLAYER_MENU' || !canLantern}
              onClick={() => battleController.chooseLanternHeal()}
              className="bd-button px-1.5 py-1.5 bg-[#1e180c] hover:bg-[#2d2411] border-[#d9a23b]/70 text-left disabled:opacity-40 flex flex-col justify-between min-h-[52px]"
            >
              <div className="flex items-center justify-between text-[9px] font-sans font-bold text-[#f2c86e]">
                <span>[L]</span>
                <span>×{lanternCharges}</span>
              </div>
              <div className="font-serif text-[10.5px] font-bold text-[#f5ebd4] flex items-center gap-1 whitespace-nowrap">
                <Flame className="w-3 h-3 text-[#f2a93b] shrink-0" />
                <span>Lanterne</span>
              </div>
            </button>

            {/* [C] Cidre */}
            <button
              type="button"
              disabled={battle.phase !== 'PLAYER_MENU' || cidreStock <= 0 || hp >= maxHp}
              onClick={() => battleController.chooseConsumable('cidre_ker_ys')}
              className="bd-button px-1.5 py-1.5 bg-[#18140d] hover:bg-[#261f14] border-[#b88b3d]/65 text-left disabled:opacity-40 flex flex-col justify-between min-h-[52px]"
            >
              <div className="flex items-center justify-between text-[9px] font-sans font-bold text-[#e6c47c]">
                <span>[C]</span>
                <span>×{cidreStock}</span>
              </div>
              <div className="font-serif text-[10.5px] font-bold text-[#efe6d2] flex items-center gap-1 whitespace-nowrap">
                <FlaskConical className="w-3 h-3 text-[#e5a93c] shrink-0" />
                <span>Cidre</span>
              </div>
            </button>

            {/* [V] Alt Consumable */}
            <button
              type="button"
              disabled={battle.phase !== 'PLAYER_MENU' || altStock <= 0}
              onClick={() => battleController.chooseConsumable(altConsumableId)}
              className="bd-button px-1.5 py-1.5 bg-[#11191d] hover:bg-[#19262c] border-[#5ccbc2]/55 text-left disabled:opacity-40 flex flex-col justify-between min-h-[52px]"
            >
              <div className="flex items-center justify-between text-[9px] font-sans font-bold text-[#9ce3dc]">
                <span>[V]</span>
                <span>×{altStock}</span>
              </div>
              <div className="font-serif text-[10.5px] font-bold text-[#e6dcc8] flex items-center gap-1 whitespace-nowrap">
                <Wind className="w-3 h-3 text-[#7de0d8] shrink-0" />
                <span>{altMeta.shortLabel}</span>
              </div>
            </button>

            {/* [F] Retreat */}
            <button
              type="button"
              disabled={battle.phase !== 'PLAYER_MENU'}
              onClick={() => {
                soundEngine.playUiClick();
                retreatFromBattle();
              }}
              title="Fuir le combat (+20 Voile, -25% cargaison non banquée)"
              className="bd-button px-1.5 py-1.5 bg-[#241113] hover:bg-[#38181b] border-[#b84646]/70 text-left disabled:opacity-40 flex flex-col justify-between min-h-[52px]"
            >
              <div className="flex items-center justify-between text-[9px] font-sans font-bold text-[#fca5a5]">
                <span>[F]</span>
                <span>+20V</span>
              </div>
              <div className="font-serif text-[10.5px] font-bold text-[#ffd6d6] flex items-center gap-1 whitespace-nowrap">
                <LogOut className="w-3 h-3 text-[#e05252] shrink-0" />
                <span>Retraite</span>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
