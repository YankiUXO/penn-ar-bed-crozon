import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  Award,
  Crosshair,
  Flame,
  FlaskConical,
  Heart,
  LogOut,
  Music,
  RefreshCw,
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
  COMBAT_DOMAINS,
  COMBAT_STATUS_META,
  type CombatDomainId,
} from '../config/combatDomains';
import {
  CONSUMABLES_CATALOG,
  LANTERN_HEAL_MAX_CHARGES,
} from '../config/consumables';
import { getDifficultyConfig } from '../config/difficulty';
import { getClassWeaponTitle, getWeaponUpgradeStats } from '../config/forging';
import {
  type PostureId,
  getPostureDef,
  getPosturesForClass,
} from '../config/postures';
import { AFFLICTIONS_CATALOG, RELICS_CATALOG } from '../config/relics';
import {
  SHIP_ACTION_LIST,
  type ShipActionId,
  getShipActionStats,
} from '../config/shipActions';
import { soundEngine } from '../engine/audio/soundEngine';
import {
  battleController,
  retreatFromBattle,
} from '../engine/battle/battleController';
import {
  subscribeGamepadButtons,
  useInputPrompts,
} from '../engine/input/inputManager';
import { runtimeState, useGameStore } from '../state/gameStore';
import { CombatAccessibilityControl } from './CombatAccessibilityControl';

type Phase1BattleController = typeof battleController & {
  choosePosture?: (postureId: PostureId) => boolean;
  chooseShipAction?: (actionId: ShipActionId) => boolean;
  triggerDefenseInput: (kind: 'parry' | 'dodge' | 'interrupt') => void;
};

const controller = battleController as Phase1BattleController;

const SHIP_ACTION_HOTKEYS: ReadonlyArray<{ code: string; label: string; id: ShipActionId }> = [
  { code: 'Digit5', label: '5', id: 'harpon_proue' },
  { code: 'Digit6', label: '6', id: 'fanal_antivoile' },
  { code: 'Digit7', label: '7', id: 'manoeuvre_barre' },
  { code: 'Digit8', label: '8', id: 'joute_pont' },
];

const BOAT_TIER_LABELS: Record<'barque' | 'chaloupe' | 'cotre', string> = {
  barque: 'Barque Côtière',
  chaloupe: 'Chaloupe à Voile',
  cotre: 'Cotre Armé',
};

function DomainPill({
  domainId,
  compact = false,
}: {
  domainId: CombatDomainId;
  compact?: boolean;
}) {
  const meta = COMBAT_DOMAINS[domainId];
  return (
    <span
      title={`${meta.name} — ${meta.description}`}
      className={`inline-flex items-center gap-0.5 font-sans font-extrabold uppercase tracking-wide border border-[#0d1114] leading-none shrink-0 ${
        compact ? 'px-1 py-[2px] text-[9px]' : 'px-1.5 py-[2px] text-[9.5px]'
      }`}
      style={{
        backgroundColor: '#0b0e11',
        color: meta.glowHex,
        boxShadow: `inset 0 0 0 1px ${meta.colorHex}55`,
      }}
    >
      <span aria-hidden="true">{meta.badgeGlyph}</span>
      <span>{meta.shortLabel}</span>
    </span>
  );
}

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
  const havreUpgrades = useGameStore((s) => s.havreUpgrades);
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
    }, 1550);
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

  const cyclePosture = useCallback(() => {
    const state = useGameStore.getState();
    const b = state.battle;
    if (b.phase !== 'PLAYER_MENU' || b.postureChangedThisTurn) return;
    const postures = getPosturesForClass(state.classId);
    const curIdx = postures.findIndex((p) => p.id === b.activePostureId);
    const nextPosture = postures[(curIdx + 1 + postures.length) % postures.length];
    if (nextPosture) {
      controller.choosePosture?.(nextPosture.id);
    }
  }, []);

  // Flat zero-submenu hotkeys:
  // [1] Attaque, [2]/[3]/[4] Compétences, [P] Posture, [5]-[8] Navire (en mer),
  // [G] Garde, [L] Lanterne, [C]/[V] Consommables, [F] Retraite (menu) / Rupture Cyan (défense)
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
        const isCyanTelegraph = b.enemyTelegraph.attackKind === 'counter_spell';
        if (e.code === 'Space') {
          e.preventDefault();
          controller.triggerDefenseInput('dodge');
        } else if (e.code === 'KeyF') {
          e.preventDefault();
          controller.triggerDefenseInput('interrupt');
        } else if (e.code === 'KeyE') {
          e.preventDefault();
          controller.triggerDefenseInput(isCyanTelegraph ? 'interrupt' : 'parry');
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

      if (e.code === 'KeyP') {
        e.preventDefault();
        cyclePosture();
        return;
      }

      if (b.plateId === 'sea_battle') {
        const shipKey = SHIP_ACTION_HOTKEYS.find((k) => k.code === e.code);
        if (shipKey) {
          e.preventDefault();
          controller.chooseShipAction?.(shipKey.id);
          return;
        }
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
        const isCyanTelegraph = b.enemyTelegraph.attackKind === 'counter_spell';
        controller.triggerDefenseInput(isCyanTelegraph ? 'interrupt' : 'parry');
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
  }, [mode, cycleTarget, cyclePosture, endBattle]);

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
        const isCyanTelegraph = b.enemyTelegraph.attackKind === 'counter_spell';
        if (button === 'B') controller.triggerDefenseInput('dodge');
        else if (button === 'Y') controller.triggerDefenseInput('interrupt');
        else if (button === 'RB') {
          controller.triggerDefenseInput(isCyanTelegraph ? 'interrupt' : 'parry');
        }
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
  const classPostures = getPosturesForClass(classId);
  const activePosture = getPostureDef(battle.activePostureId, classId);
  const apCostDelta = activePosture.apCostDelta ?? 0;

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

  const isSeaBattle = battle.plateId === 'sea_battle';
  const boatTier = runtimeState.battle.seaBoatTier ?? 'barque';
  const isTacticalAuto = battle.accessibilityMode === 'tactical_auto';
  const isTimingFocus =
    (battle.phase === 'PLAYER_QTE' && Boolean(battle.attackQte?.active)) ||
    (battle.phase === 'ENEMY_TELEGRAPH' && Boolean(battle.enemyTelegraph?.active));

  const selectedEnemy =
    battle.enemies[battle.selectedTargetIndex] ??
    battle.enemies.find((e) => e.alive) ??
    null;
  const selectedWeaknesses = selectedEnemy?.discoveredWeaknesses ?? [];

  const qte = battle.attackQte;
  const tele = battle.enemyTelegraph;
  const isCrimson = Boolean(tele?.active && tele.attackKind === 'crimson_unblockable');
  const isCyan = Boolean(tele?.active && tele.attackKind === 'counter_spell');
  const interruptStart = tele?.interruptWindowStart ?? tele?.parryWindowStart ?? 0.56;
  const interruptEnd = tele?.interruptWindowEnd ?? tele?.parryWindowEnd ?? 0.84;
  const teleInParry = Boolean(
    tele?.active &&
      !isCrimson &&
      !isCyan &&
      tele.progress >= tele.parryWindowStart &&
      tele.progress <= tele.parryWindowEnd
  );
  const teleInInterrupt = Boolean(
    tele?.active &&
      isCyan &&
      tele.progress >= interruptStart &&
      tele.progress <= interruptEnd
  );
  const teleInDodge = Boolean(
    tele?.active &&
      tele.progress >= tele.dodgeWindowStart &&
      tele.progress <= tele.dodgeWindowEnd
  );
  const canFreeCyanInterrupt = Boolean(activePosture.canInterruptCyan);
  const canPayCyanInterrupt = canFreeCyanInterrupt || battle.ap >= 1;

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
          18% { opacity: 1; transform: translate(-50%, -6px) scale(1.12); }
          80% { opacity: 1; transform: translate(-50%, -22px) scale(1.0); }
          100% { opacity: 0; transform: translate(-50%, -36px) scale(0.95); }
        }
        @keyframes pabCyanPulse {
          0%, 100% { box-shadow: 0 0 0 1px rgba(76, 242, 223, 0.45), 0 0 14px rgba(76, 242, 223, 0.25); }
          50% { box-shadow: 0 0 0 2px rgba(76, 242, 223, 0.9), 0 0 22px rgba(76, 242, 223, 0.55); }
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

      {/* Floating Damage, Reaction, Status, Interrupt & Ship Popups */}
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
                    : { left: '24%', bottom: `calc(26% + ${yOffset}px)` };
            const tone =
              popup.tone === 'crit'
                ? 'text-2xl text-[#ffd97d]'
                : popup.tone === 'reaction'
                  ? 'text-2xl text-[#fef08a] px-2 py-0.5 bg-[#0d1114]/90 border-2 border-[#e6c47c]'
                  : popup.tone === 'interrupt'
                    ? 'text-2xl text-[#67f8e8] px-2 py-0.5 bg-[#081b20]/90 border-2 border-[#4cf2df]'
                    : popup.tone === 'ship'
                      ? 'text-xl text-[#fde68a] px-2 py-0.5 bg-[#121a21]/90 border-2 border-[#d4a359]'
                      : popup.tone === 'status'
                        ? 'text-sm text-[#ddd6fe] px-1.5 py-0.5 bg-[#131020]/90 border border-[#8b5cf6]'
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

      {/* TOP BAR: Compact Encounter Header + Top-Margin Callout Banner + Enemy Cards */}
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          {/* Left Meta & Sea Status */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
            <div className="bd-panel border-2 border-[#0d1114] px-2.5 py-1 flex items-center gap-2 text-[11px] font-sans shadow-[2px_3px_0_#050709]">
              <span className="font-serif font-bold uppercase tracking-wider text-[#e6c47c]">
                Tour {battle.turnNumber}
              </span>
              <span className="text-parchment/40">·</span>
              <span className="text-[#9ce3dc] uppercase text-[10.5px] font-semibold inline-flex items-center gap-1">
                {isSeaBattle && <Anchor className="w-3 h-3 text-[#7dd3fc]" />}
                {isSeaBattle
                  ? `En mer · ${BOAT_TIER_LABELS[boatTier]}`
                  : battle.plateId === 'pen_hir_combat'
                    ? 'Pen-Hir'
                    : 'Dolmen'}
              </span>
              <span className="px-1.5 py-[1px] bg-[#0b0e10] border border-[#3a4348] text-[10px] text-parchment/80">
                {diffCfg.label}
              </span>
            </div>

            {isSeaBattle && battle.seaFogActive && (
              <span
                title="Brouillard tactique en mer : utilisez Fanal Anti-Voile [6] pour dissiper la brume et révéler les faiblesses."
                className="px-2 py-1 bg-[#0e1a22]/95 border-2 border-[#0d1114] shadow-[2px_2px_0_#050709] text-[10.5px] font-sans font-bold uppercase tracking-wider text-[#93c5fd] inline-flex items-center gap-1"
              >
                <Wind className="w-3 h-3 text-[#38bdf8]" />
                Brume Tactique
              </span>
            )}

            {isSeaBattle && battle.helmEvasionActive && (
              <span
                title="Manœuvre de Barre active : neutralise la prochaine attaque de zone ou vague."
                className="px-2 py-1 bg-[#0c2329]/95 border-2 border-[#38bdf8] text-[10.5px] font-sans font-extrabold uppercase tracking-wider text-[#bae6fd] inline-flex items-center gap-1"
              >
                <ShieldCheck className="w-3 h-3 text-[#38bdf8]" />
                Barre Active
              </span>
            )}

            {activeRoastBuff && (
              <span
                className={`px-2 py-1 border-2 border-[#0d1114] text-[10.5px] font-sans font-extrabold uppercase tracking-wider inline-flex items-center gap-1 ${
                  activeRoastBuff === 'verbe_tranchant'
                    ? 'bg-[#21190a]/95 text-[#f5d88f]'
                    : 'bg-[#2e1214]/95 text-[#fca5a5]'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                {activeRoastBuff === 'verbe_tranchant'
                  ? 'Verbe Tranchant (+1 PA T1)'
                  : 'Risée du Port (-1 PA T1)'}
              </span>
            )}

            {battle.lastReactionLabel && (
              <span
                title="Dernière réaction élémentaire déclenchée"
                className="px-2 py-1 bg-[#22190a]/95 border-2 border-[#e6c47c] text-[10.5px] font-serif font-extrabold uppercase tracking-wider text-[#fef08a] inline-flex items-center gap-1 shadow-[2px_2px_0_#050709]"
              >
                <Sparkles className="w-3 h-3 text-[#f5d88f]" />
                {battle.lastReactionLabel}
              </span>
            )}
          </div>

          {/* Center Top-Margin Callout Banner (strictly ABOVE enemy bodies) */}
          <div className="hidden md:flex flex-1 justify-center items-center px-2 min-h-[28px]">
            {calloutVisible &&
              battle.callout &&
              battle.phase !== 'VICTORY' &&
              battle.phase !== 'DEFEAT' && (
                <div
                  key={battle.callout.seq}
                  className={`bd-panel px-4 py-1 border-2 font-serif text-xs md:text-sm font-extrabold uppercase tracking-[0.16em] whitespace-nowrap shadow-[3px_3px_0_#050709] ${
                    battle.callout.tone === 'gold'
                      ? 'border-[#e6c47c] text-[#f5d88f]'
                      : battle.callout.tone === 'crimson'
                        ? 'border-[#e05252] text-[#fca5a5]'
                        : battle.callout.tone === 'cyan'
                          ? 'border-[#4cf2df] text-[#98f5eb]'
                          : 'border-[#6d787f] text-[#e6dcc8]'
                  }`}
                >
                  {battle.callout.text}
                </div>
              )}
          </div>

          {/* Right Quick QTE Accessibility Toggle + Audio / Settings */}
          <div className="pointer-events-auto flex items-center gap-1">
            <CombatAccessibilityControl compact />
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

        {/* Mobile Callout Banner */}
        {calloutVisible &&
          battle.callout &&
          battle.phase !== 'VICTORY' &&
          battle.phase !== 'DEFEAT' && (
            <div className="flex md:hidden justify-center">
              <div
                key={battle.callout.seq}
                className={`bd-panel px-4 py-1 border-2 font-serif text-xs font-extrabold uppercase tracking-[0.14em] whitespace-nowrap ${
                  battle.callout.tone === 'gold'
                    ? 'border-[#e6c47c] text-[#f5d88f]'
                    : battle.callout.tone === 'crimson'
                      ? 'border-[#e05252] text-[#fca5a5]'
                      : battle.callout.tone === 'cyan'
                        ? 'border-[#4cf2df] text-[#98f5eb]'
                        : 'border-[#6d787f] text-[#e6dcc8]'
                }`}
              >
                {battle.callout.text}
              </div>
            </div>
          )}

        {/* Enemy Status Plates — Franco-Belgian inked cards with Breton Domains, Weaknesses, Extended Statuses & Cyan Interrupt Badge */}
        <div className="mt-1 lg:mt-3 w-full lg:w-[66%] lg:self-end lg:mr-3 flex flex-wrap justify-center gap-2.5">
          {battle.enemies.map((enemy, idx) => {
            const isSelected = idx === battle.selectedTargetIndex && enemy.alive;
            const eHpPct = Math.max(0, Math.min(100, (enemy.hp / Math.max(1, enemy.maxHp)) * 100));
            const eBreakPct = Math.max(
              0,
              Math.min(100, (enemy.breakGauge / Math.max(1, enemy.maxBreak)) * 100)
            );
            const activeStatuses = (enemy.statuses ?? []).filter((st) => st.turns > 0);
            const hasStatusMark = activeStatuses.some((st) => st.id === 'marque_annwn');
            const discoveredWeak = enemy.discoveredWeaknesses ?? [];
            const isChargingCyan =
              enemy.alive &&
              !enemy.broken &&
              (Boolean(enemy.interruptible) ||
                (enemy.chargingSpellTurns ?? 0) > 0 ||
                enemy.intentKind === 'charged_spell');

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
                style={
                  isChargingCyan
                    ? { animation: 'pabCyanPulse 1.5s ease-in-out infinite' }
                    : undefined
                }
                className={`pointer-events-auto bd-panel text-left px-3 py-2 border-2 transition-all min-w-[210px] max-w-[295px] flex-1 shadow-[3px_4px_0_#06080a] ${
                  !enemy.alive
                    ? 'opacity-40 border-[#1e2428]'
                    : isChargingCyan
                      ? 'border-[#4cf2df]'
                      : isSelected
                        ? 'border-[#e6c47c] shadow-[0_0_16px_rgba(230,196,124,0.32),3px_4px_0_#06080a]'
                        : 'border-[#0d1114] hover:border-[#8a7654]'
                }`}
              >
                {/* Name + Primary Domain + HP */}
                <div className="flex items-center justify-between gap-1.5 text-xs">
                  <span className="font-serif font-bold text-[#f2e8d2] truncate flex items-center gap-1.5">
                    {isSelected && <Crosshair className="w-3.5 h-3.5 text-[#e6c47c] shrink-0" />}
                    <span className="truncate">{enemy.name}</span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {enemy.primaryDomain && (
                      <DomainPill domainId={enemy.primaryDomain} compact />
                    )}
                    <span className="text-[11px] font-sans font-bold text-[#ece3d0] tabular-nums">
                      {enemy.hp}/{enemy.maxHp}
                    </span>
                  </div>
                </div>

                {/* Thick Inked HP Bar (12px) */}
                <div className="h-3 w-full bg-[#06080a] border-2 border-[#0d1114] mt-1.5 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      enemy.isBoss
                        ? 'bg-gradient-to-r from-[#7f1d1d] to-[#dc2626]'
                        : 'bg-gradient-to-r from-[#6e2121] to-[#c94141]'
                    }`}
                    style={{ width: `${eHpPct}%` }}
                  />
                </div>

                {/* Thick Readable Break Gauge (10px) with inked quarter notches */}
                <div className="relative h-2.5 w-full bg-[#06080a] border border-[#2d383e] mt-1 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      enemy.broken
                        ? 'bg-gradient-to-r from-[#c89b4b] to-[#f2d68d]'
                        : 'bg-gradient-to-r from-[#2c8c86] to-[#5ccbc2]'
                    }`}
                    style={{ width: `${enemy.broken ? 100 : eBreakPct}%` }}
                  />
                  <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-black/70" />
                  <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-black/70" />
                  <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-black/70" />
                </div>

                {/* Intent / Cyan Interruptible Charge Row */}
                <div className="mt-1.5 flex items-center justify-between gap-1.5 text-[10.5px] font-sans">
                  {enemy.broken ? (
                    <span className="text-[#f2d68d] font-extrabold uppercase tracking-wide truncate">
                      BRISÉ (Tour passé)
                    </span>
                  ) : isChargingCyan ? (
                    <span
                      title="Sort chargé interruptible : frappez avec une compétence de rupture Cyan ou interrompez [F] pendant le télégraphe Cyan."
                      className="inline-flex items-center gap-1 px-1.5 py-[1px] bg-[#07262a] border border-[#4cf2df] text-[#7ef9eb] font-extrabold uppercase text-[9.5px] tracking-wide truncate"
                    >
                      <Sparkles className="w-3 h-3 shrink-0 text-[#4cf2df]" />
                      <span className="truncate">
                        {enemy.chargingSpellName ?? enemy.intentName} · RUPTURE
                      </span>
                    </span>
                  ) : (
                    <span className="text-parchment/85 truncate inline-flex items-center gap-1">
                      {enemy.intentKind === 'guard_stance' ? (
                        <Shield className="w-3 h-3 text-[#e6c47c] shrink-0" />
                      ) : enemy.intentKind === 'ally_heal' ? (
                        <Heart className="w-3 h-3 text-[#6ee7b7] shrink-0" />
                      ) : enemy.intentKind === 'chant_bolster' ? (
                        <Sparkles className="w-3 h-3 text-[#c4b5fd] shrink-0" />
                      ) : (
                        <Swords className="w-3 h-3 text-[#f87171] shrink-0" />
                      )}
                      <span className="truncate">
                        {enemy.intentName}
                        {enemy.intentBeats > 1 ? ` ×${enemy.intentBeats}` : ''}
                      </span>
                    </span>
                  )}

                  {!enemy.broken && (
                    <span className="text-[10px] text-[#9ce3dc] tabular-nums font-semibold shrink-0">
                      {enemy.breakGauge}/{enemy.maxBreak}
                    </span>
                  )}
                </div>

                {/* Discovered Weaknesses + Extended Statuses + Armor/Shield Badges */}
                <div className="mt-1.5 pt-1 border-t border-parchment/10 flex flex-wrap items-center justify-between gap-1">
                  {/* Weaknesses */}
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[9px] font-sans uppercase tracking-wider text-parchment/55">
                      Faibl.
                    </span>
                    {discoveredWeak.length > 0 ? (
                      discoveredWeak.map((domId) => (
                        <DomainPill key={domId} domainId={domId} compact />
                      ))
                    ) : (
                      <span
                        title="Faiblesses élémentaires inconnues — testez les Domaines Bretons ou lancez Fanal Anti-Voile."
                        className="px-1 py-[1px] bg-[#0b0e11] border border-[#30393e] text-[9px] font-sans text-parchment/55"
                      >
                        ?
                      </span>
                    )}
                  </div>

                  {/* Active Statuses & Modifiers */}
                  <div className="flex flex-wrap items-center gap-1 justify-end">
                    {enemy.shieldHp > 0 && (
                      <span className="px-1 py-[1px] bg-[#10262b] border border-[#5ccbc2]/70 text-[9.5px] font-sans font-bold text-[#7ef2ea]">
                        +{enemy.shieldHp}
                      </span>
                    )}
                    {enemy.armorActive && (
                      <span className="px-1 py-[1px] bg-[#261c0d] border border-[#c89b4b]/70 text-[9.5px] font-sans font-bold text-[#f2d68d]">
                        Armure
                      </span>
                    )}
                    {enemy.bolsteredTurns > 0 && (
                      <span className="px-1 py-[1px] bg-[#261736] border border-[#c084fc]/70 text-[9.5px] font-sans font-bold text-[#e9d5ff]">
                        Renf. {enemy.bolsteredTurns}t
                      </span>
                    )}
                    {enemy.guardedById && (
                      <span className="px-1 py-[1px] bg-[#1b2228] border border-[#94a3b8]/70 text-[9.5px] font-sans font-bold text-[#cbd5e1]">
                        Protégé
                      </span>
                    )}
                    {enemy.markedByVeil && !hasStatusMark && (
                      <span className="px-1 py-[1px] bg-[#102721] border border-[#5ef7be]/70 text-[9.5px] font-sans font-bold text-[#86efac]">
                        MRQ
                      </span>
                    )}
                    {activeStatuses.map((st) => {
                      const meta = COMBAT_STATUS_META[st.id];
                      if (!meta) return null;
                      return (
                        <span
                          key={st.id}
                          title={`${meta.label} (${st.turns} tour${st.turns > 1 ? 's' : ''}) — ${meta.description}`}
                          className="px-1 py-[1px] text-[9.5px] font-sans font-extrabold border border-[#0d1114] leading-tight"
                          style={{
                            backgroundColor: '#0c1014',
                            color: meta.colorHex,
                            boxShadow: `inset 0 0 0 1px ${meta.colorHex}80`,
                          }}
                        >
                          {meta.shortLabel} {st.turns}t
                        </span>
                      );
                    })}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* CENTER DYNAMIC BAND: Attack QTE + Ultra-Readable Telegraph (Gold / Crimson / Cyan) + Victory/Defeat */}
      <div className="flex flex-col items-center justify-center gap-2 my-auto">
        {/* Attack QTE Timing Bar */}
        {battle.phase === 'PLAYER_QTE' && qte?.active && (
          <div className="pointer-events-auto bd-panel-parchment border-2 border-[#0d1114] px-4 py-2.5 w-[330px] sm:w-[400px] space-y-1.5 shadow-[4px_5px_0_#050709]">
            <div className="flex items-center justify-between gap-2 text-[11px] font-sans">
              <span className="font-serif font-extrabold uppercase tracking-wider text-[#e6c47c] flex items-center gap-1.5">
                <Swords className="w-3.5 h-3.5 text-[#f2c86e]" />
                Frappe {qte.beatIndex + 1}/{qte.totalBeats}
              </span>
              {isTacticalAuto ? (
                <span className="px-1.5 py-0.5 bg-[#1c1330] border border-[#a78bfa] text-[10px] font-extrabold uppercase text-[#ddd6fe]">
                  Tactique Auto
                </span>
              ) : (
                <span className="text-[#9ce3dc] font-extrabold">
                  [{isGamepad ? 'A' : 'Espace / Clic G'}]
                </span>
              )}
            </div>
            <div className="relative h-5 bg-[#07090b] border-2 border-[#0d1114] overflow-hidden">
              <div
                className="absolute inset-y-0 bg-[#5ccbc2]/30 border-x border-[#5ccbc2]/75"
                style={{
                  left: `${Math.max(0, (qte.targetPos - qte.tolerance * 1.5) * 100)}%`,
                  width: `${Math.min(100, qte.tolerance * 3.0 * 100)}%`,
                }}
              />
              <div
                className="absolute inset-y-0 bg-[#f2c86e]/70 border-x-2 border-[#ffd97d]"
                style={{
                  left: `${Math.max(0, (qte.targetPos - qte.tolerance * 0.72) * 100)}%`,
                  width: `${Math.min(100, qte.tolerance * 1.44 * 100)}%`,
                }}
              />
              <div
                className="absolute inset-y-0 w-1.5 bg-white shadow-[0_0_10px_#fff]"
                style={{ left: `${qte.progress * 100}%`, transform: 'translateX(-50%)' }}
              />
            </div>
          </div>
        )}

        {/* Enemy Telegraph Defense Bar — Distinct Color + Geometric Shape + Icon + Text */}
        {battle.phase === 'ENEMY_TELEGRAPH' && tele?.active && (
          <div
            className={`pointer-events-auto bd-panel border-2 px-4 py-3 w-[350px] sm:w-[445px] space-y-2 shadow-[4px_5px_0_#050709] ${
              isCrimson
                ? 'border-[#ef4444] bg-[#1a0b0d]/95'
                : isCyan
                  ? 'border-[#4cf2df] bg-[#081a1e]/95'
                  : 'border-[#e6c47c] bg-[#14130f]/95'
            }`}
          >
            {/* Geometric Shape Emblem + Telegraph Classification Header */}
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                {/* Distinct Geometric Shape Badge: Diamond (Gold) / Triangle (Crimson) / Hexagon (Cyan) */}
                {isCrimson ? (
                  <div
                    aria-hidden="true"
                    className="w-8 h-8 shrink-0 flex items-center justify-center bg-[#dc2626] border border-[#0d1114] text-[#fff5f5]"
                    style={{ clipPath: 'polygon(50% 4%, 98% 94%, 2% 94%)' }}
                  >
                    <AlertTriangle className="w-4 h-4 mt-1.5 stroke-[2.5]" />
                  </div>
                ) : isCyan ? (
                  <div
                    aria-hidden="true"
                    className="w-8 h-8 shrink-0 flex items-center justify-center bg-[#14b8a6] border border-[#0d1114] text-[#041416]"
                    style={{
                      clipPath:
                        'polygon(25% 4%, 75% 4%, 100% 50%, 75% 96%, 25% 96%, 0% 50%)',
                    }}
                  >
                    <Sparkles className="w-4 h-4 stroke-[2.5]" />
                  </div>
                ) : (
                  <div
                    aria-hidden="true"
                    className="w-7 h-7 shrink-0 rotate-45 flex items-center justify-center bg-[#e6c47c] border-2 border-[#0d1114] text-[#0d1114] mx-0.5"
                  >
                    <Shield className="w-3.5 h-3.5 -rotate-45 stroke-[2.5]" />
                  </div>
                )}

                <div className="min-w-0">
                  <div
                    className={`font-serif text-xs font-extrabold uppercase tracking-[0.12em] truncate ${
                      isCrimson
                        ? 'text-[#fca5a5]'
                        : isCyan
                          ? 'text-[#67f8e8]'
                          : 'text-[#f5d88f]'
                    }`}
                  >
                    {isCrimson
                      ? 'ESQUIVE OBLIGATOIRE'
                      : isCyan
                        ? 'RUPTURE RUNIQUE [F/E] / ESQUIVE'
                        : 'PARADE / ESQUIVE'}
                  </div>
                  <div className="text-[10.5px] font-sans text-parchment/85 flex items-center gap-1.5 truncate">
                    <span className="truncate font-semibold">
                      {tele.attackName} · {tele.beatIndex + 1}/{tele.totalBeats}
                    </span>
                    {tele.domain && <DomainPill domainId={tele.domain} compact />}
                  </div>
                </div>
              </div>

              {isTacticalAuto ? (
                <span className="px-1.5 py-0.5 bg-[#1c1330] border border-[#a78bfa] text-[9.5px] font-sans font-extrabold uppercase text-[#ddd6fe] shrink-0">
                  Auto
                </span>
              ) : isCyan ? (
                <span
                  className={`px-1.5 py-0.5 border text-[9.5px] font-sans font-extrabold uppercase shrink-0 ${
                    canFreeCyanInterrupt
                      ? 'bg-[#082d30] border-[#4cf2df] text-[#7ef9eb]'
                      : canPayCyanInterrupt
                        ? 'bg-[#1f190c] border-[#e6c47c] text-[#f5d88f]'
                        : 'bg-[#2a1215] border-[#ef4444] text-[#fca5a5]'
                  }`}
                >
                  {canFreeCyanInterrupt
                    ? 'Posture · Gratuit'
                    : canPayCyanInterrupt
                      ? 'Rupture · 1 PA'
                      : '0 PA · Esquive'}
                </span>
              ) : null}
            </div>

            {/* High-Contrast Telegraph Timing Bar */}
            <div className="relative h-5 bg-[#06080a] border-2 border-[#0d1114] overflow-hidden">
              {/* Dodge window */}
              <div
                className={`absolute inset-y-0 ${
                  teleInDodge ? 'bg-[#38bdf8]/60' : 'bg-[#38bdf8]/25'
                } border-x border-[#7dd3fc]/80`}
                style={{
                  left: `${tele.dodgeWindowStart * 100}%`,
                  width: `${Math.max(4, (tele.dodgeWindowEnd - tele.dodgeWindowStart) * 100)}%`,
                }}
              />
              {/* Gold Parry sweet-spot */}
              {!isCrimson && !isCyan && (
                <div
                  className={`absolute inset-y-0 ${
                    teleInParry ? 'bg-[#f5d88f]/95' : 'bg-[#e6c47c]/60'
                  } border-x-2 border-[#ffd97d]`}
                  style={{
                    left: `${tele.parryWindowStart * 100}%`,
                    width: `${Math.max(3, (tele.parryWindowEnd - tele.parryWindowStart) * 100)}%`,
                  }}
                />
              )}
              {/* Cyan Runic Interrupt sweet-spot */}
              {isCyan && (
                <div
                  className={`absolute inset-y-0 ${
                    teleInInterrupt ? 'bg-[#4cf2df]/95' : 'bg-[#2dd4bf]/55'
                  } border-x-2 border-[#a7fff6]`}
                  style={{
                    left: `${interruptStart * 100}%`,
                    width: `${Math.max(4, (interruptEnd - interruptStart) * 100)}%`,
                  }}
                />
              )}
              {/* Live Moving Cursor */}
              <div
                className={`absolute inset-y-0 w-1.5 ${
                  tele.feintStutterActive
                    ? 'bg-amber-300'
                    : isCrimson
                      ? 'bg-[#ef4444]'
                      : isCyan
                        ? 'bg-[#67f8e8]'
                        : 'bg-white'
                } shadow-[0_0_10px_#fff]`}
                style={{ left: `${tele.progress * 100}%`, transform: 'translateX(-50%)' }}
              />
            </div>

            {/* Interactive Defense Hint Buttons (accessible by keyboard, gamepad, or click) */}
            {!isTacticalAuto && (
              <div className="flex items-center justify-between gap-2 text-[10.5px] font-sans">
                {isCrimson ? (
                  <button
                    type="button"
                    onClick={() => controller.triggerDefenseInput('dodge')}
                    className="bd-button flex-1 py-1 px-2 bg-[#3a1216] hover:bg-[#52191f] !border-[#ef4444] text-[#fecaca] font-extrabold uppercase tracking-wider"
                  >
                    [{isGamepad ? 'B' : 'Espace'}] Esquive Obligatoire !
                  </button>
                ) : isCyan ? (
                  <>
                    <button
                      type="button"
                      disabled={!canPayCyanInterrupt}
                      onClick={() => controller.triggerDefenseInput('interrupt')}
                      className="bd-button flex-1 py-1 px-2 bg-[#0c2d31] hover:bg-[#134248] !border-[#4cf2df] text-[#99f6e4] font-extrabold uppercase tracking-wider disabled:opacity-45"
                    >
                      [{isGamepad ? 'Y / RB' : 'F / E / Clic D'}] Rupture Runique
                    </button>
                    <button
                      type="button"
                      onClick={() => controller.triggerDefenseInput('dodge')}
                      className="bd-button py-1 px-2.5 bg-[#10202b] hover:bg-[#173040] !border-[#38bdf8] text-[#bae6fd] font-bold uppercase"
                    >
                      [{isGamepad ? 'B' : 'Espace'}] Esquive
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => controller.triggerDefenseInput('parry')}
                      className="bd-button flex-1 py-1 px-2 bg-[#2a210d] hover:bg-[#3e3013] !border-[#e6c47c] text-[#fde68a] font-extrabold uppercase tracking-wider"
                    >
                      [{isGamepad ? 'RB' : 'E / Clic D'}] Parer (Or)
                    </button>
                    <button
                      type="button"
                      onClick={() => controller.triggerDefenseInput('dodge')}
                      className="bd-button flex-1 py-1 px-2 bg-[#10202b] hover:bg-[#173040] !border-[#38bdf8] text-[#bae6fd] font-bold uppercase tracking-wider"
                    >
                      [{isGamepad ? 'B' : 'Espace'}] Esquive
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* Victory / Defeat Inline Card */}
        {(battle.phase === 'VICTORY' || battle.phase === 'DEFEAT') && (
          <div className="pointer-events-auto bd-panel-parchment px-6 py-4 max-w-md w-full text-center space-y-2.5 border-2 border-[#e6c47c] shadow-[4px_5px_0_#050709]">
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

      {/* BOTTOM STRIP: Dimmed during QTE/Telegraph for zero visual clutter */}
      <div
        className={`flex flex-col gap-1.5 transition-opacity duration-150 ${
          isTimingFocus ? 'opacity-35 pointer-events-none' : 'pointer-events-auto opacity-100'
        }`}
      >
        {/* Target Cycle Hint (only on PLAYER_MENU with multiple living enemies) */}
        {battle.enemies.filter((e) => e.alive).length > 1 && battle.phase === 'PLAYER_MENU' && (
          <div className="pointer-events-none flex justify-center">
            <span className="bd-panel border border-[#c89b4b]/60 px-3 py-0.5 text-[10.5px] font-sans text-[#ece3d0]">
              {glyph('target_prev')} / {glyph('target_next')} Changer de cible
            </span>
          </div>
        )}

        {/* CONTEXTUAL TACTICAL STRIP: 3-Posture Switcher + Dedicated Ship Actions Bar (on sea_battle) */}
        <div className="flex flex-col lg:flex-row items-stretch gap-1.5">
          {/* 3-Posture Selector */}
          <div className="bd-panel border-2 border-[#0d1114] px-2 py-1.5 flex-1 flex flex-wrap items-center justify-between gap-2 shadow-[2px_3px_0_#050709]">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                title="Changez de posture 1 fois par tour (action gratuite, touche [P]) pour adapter vos bonus de combat."
                className="text-[10px] font-serif font-extrabold uppercase tracking-[0.14em] text-[#e6c47c] flex items-center gap-1 pr-1"
              >
                <RefreshCw className="w-3 h-3 text-[#c89b4b]" />
                <span>Posture</span>
                <span className="font-sans text-[9.5px] text-parchment/60">[P]</span>
              </span>

              <div className="flex items-center gap-1">
                {classPostures.map((posture) => {
                  const isActive = posture.id === activePosture.id;
                  const canSwitch =
                    battle.phase === 'PLAYER_MENU' &&
                    !battle.postureChangedThisTurn &&
                    !isActive;
                  return (
                    <button
                      key={posture.id}
                      type="button"
                      disabled={!isActive && !canSwitch}
                      onClick={() => {
                        if (canSwitch) {
                          controller.choosePosture?.(posture.id);
                        }
                      }}
                      title={`${posture.name} (${COMBAT_DOMAINS[posture.domain].name}) — ${posture.description} [${posture.skillBonusSummary}]`}
                      className={`bd-button px-2 py-1 text-[10.5px] font-sans font-bold flex items-center gap-1.5 transition-all ${
                        isActive
                          ? 'bg-[#1a1812] text-[#faf3e0]'
                          : canSwitch
                            ? 'bg-[#0b0f12] hover:bg-[#171f25] text-parchment/80'
                            : 'bg-[#0b0d0f] text-parchment/45 cursor-not-allowed opacity-65'
                      }`}
                      style={
                        isActive
                          ? {
                              borderColor: posture.auraColorHex,
                              boxShadow: `0 0 10px ${posture.auraColorHex}40, inset 0 0 0 1px ${posture.colorHex}80`,
                            }
                          : undefined
                      }
                    >
                      <span
                        aria-hidden="true"
                        className="text-xs leading-none"
                        style={{ color: posture.auraColorHex }}
                      >
                        {posture.badgeGlyph}
                      </span>
                      <span className="font-serif tracking-wide">{posture.shortName}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2 text-[10px] font-sans min-w-0">
              <span className="text-[#ded5c3]/85 truncate hidden sm:inline">
                {activePosture.skillBonusSummary}
              </span>
              <span
                className={`px-1.5 py-[1px] border text-[9.5px] font-bold uppercase shrink-0 ${
                  battle.postureChangedThisTurn
                    ? 'bg-[#14171a] border-[#384046] text-parchment/55'
                    : 'bg-[#102428] border-[#5ccbc2]/70 text-[#7ef2ea]'
                }`}
              >
                {battle.postureChangedThisTurn ? 'Changée (0/1)' : '1×/tour'}
              </span>
            </div>
          </div>

          {/* Dedicated Ship Actions Bar (only visible during sea_battle) */}
          {isSeaBattle && (
            <div className="bd-panel border-2 border-[#0d1114] px-2 py-1.5 lg:max-w-[54%] flex flex-wrap items-center gap-1.5 bg-[#0c141a]/95 shadow-[2px_3px_0_#050709]">
              <span className="text-[10px] font-serif font-extrabold uppercase tracking-[0.14em] text-[#7dd3fc] flex items-center gap-1 pr-1 shrink-0">
                <Anchor className="w-3 h-3 text-[#38bdf8]" />
                <span>Navire</span>
              </span>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 flex-1">
                {SHIP_ACTION_LIST.map((action, idx) => {
                  const hotkey = SHIP_ACTION_HOTKEYS[idx]?.label ?? String(idx + 5);
                  const cd = battle.shipActionCooldowns?.[action.id] ?? 0;
                  const stats = getShipActionStats(action.id, havreUpgrades);
                  const joustBlocked =
                    action.id === 'joute_pont' &&
                    (!battle.deckJoustAvailable || battle.deckJoustRequested);
                  const disabled =
                    battle.phase !== 'PLAYER_MENU' || cd > 0 || joustBlocked;
                  const domainMeta = COMBAT_DOMAINS[action.domain];
                  const tooltip = [
                    `${action.name} [${hotkey}] (${domainMeta.name})`,
                    action.description,
                    stats.upgradedLabel
                      ? `Amélioration active : ${stats.upgradedLabel}`
                      : action.upgradeHint,
                    joustBlocked
                      ? battle.deckJoustRequested
                        ? 'Joute de pont déjà engagée.'
                        : 'Aucun adversaire réceptif aux pourparlers.'
                      : cd > 0
                        ? `Recharge restante : ${cd} tour(s).`
                        : `Prêt (recharge ${stats.cooldown} tours).`,
                  ].join(' — ');

                  return (
                    <button
                      key={action.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => controller.chooseShipAction?.(action.id)}
                      title={tooltip}
                      className={`bd-button px-2 py-1 text-left flex items-center justify-between gap-1.5 text-[10.5px] font-sans ${
                        disabled
                          ? 'bg-[#12171b] border-[#313b42] text-parchment/50 cursor-not-allowed'
                          : 'bg-[#10212b] hover:bg-[#173040] border-[#38bdf8]/70 text-[#e0f2fe]'
                      }`}
                    >
                      <span className="flex items-center gap-1 min-w-0">
                        <span className="text-[9.5px] font-bold text-[#7dd3fc]">[{hotkey}]</span>
                        <span aria-hidden="true" style={{ color: action.colorHex }}>
                          {action.badgeGlyph}
                        </span>
                        <span className="font-serif font-bold truncate">{action.shortName}</span>
                      </span>
                      <span className="flex items-center gap-0.5 shrink-0">
                        {stats.upgradedLabel && (
                          <span
                            title={`Renforcé : ${stats.upgradedLabel}`}
                            className="text-[9.5px] text-[#ffd97d] font-extrabold"
                          >
                            ★
                          </span>
                        )}
                        {cd > 0 ? (
                          <span className="px-1 bg-[#261417] border border-[#b94a4a] text-[9px] font-bold text-[#fca5a5] tabular-nums">
                            {cd}t
                          </span>
                        ) : joustBlocked ? (
                          <span className="text-[9px] text-parchment/45">—</span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* MAIN COMMAND ROW: Hero Vitals + Actions [1–4] + Tactique [G/L/C/V/F] */}
        <div className="flex flex-col xl:flex-row items-stretch xl:items-end gap-2">
          {/* Hero Vitals Compact */}
          <div className="bd-panel-parchment border-2 border-[#0d1114] px-3 py-2 xl:w-[252px] shrink-0 space-y-1.5 shadow-[3px_4px_0_#050709]">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-serif text-xs font-bold text-[#f2e8d2] truncate">
                  {cls.name}{' '}
                  <span className="text-[#c89b4b] font-sans text-[11px]">R{rank}</span>
                </div>
                <div className="text-[10px] font-sans text-parchment/70 truncate">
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

            {/* HP Label + Thick Inked Bar */}
            <div className="space-y-0.5">
              <div className="flex items-center justify-between text-[11px] font-sans font-bold leading-none">
                <span className="text-parchment/70 uppercase tracking-wider text-[10px]">Santé</span>
                <span className="text-[#f2e8d2] tabular-nums">
                  {Math.round(hp)} / {maxHp} PV
                </span>
              </div>
              <div className="h-3 bg-[#07090b] border-2 border-[#0d1114] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#7f1d1d] to-[#c94a4a] transition-all duration-150"
                  style={{ width: `${hpPct}%` }}
                />
              </div>
            </div>

            {/* AP Diamond Pips (0..8) + Shield + Afflictions */}
            <div className="flex items-center justify-between gap-1 text-[10.5px] font-sans">
              <div className="flex items-center gap-1">
                {Array.from({ length: battle.maxAp }).map((_, i) => (
                  <span
                    key={i}
                    className={`w-2 h-2 rotate-45 border border-black ${
                      i < battle.ap ? 'bg-[#f2c86e] shadow-[0_0_4px_#f2c86e]' : 'bg-[#1a1f24]'
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1">
                {battle.shieldHp > 0 && (
                  <span className="px-1 bg-[#10262b] border border-[#5ccbc2]/70 text-[#7ef2ea] inline-flex items-center gap-0.5 font-bold">
                    <ShieldCheck className="w-3 h-3" />
                    {battle.shieldHp}
                  </span>
                )}
                {battle.playerAfflictions.map((af) => (
                  <span
                    key={af}
                    className="px-1 bg-[#2f1214] border border-[#d95b5b]/70 text-[#fca5a5] inline-flex items-center gap-0.5"
                    title={AFFLICTIONS_CATALOG[af].name}
                  >
                    <AlertTriangle className="w-3 h-3" />
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* 2 Clear Visual Command Groups: Actions [1–4] & Tactique [G/L/C/V/F] */}
          <div className="flex-1 flex flex-col lg:flex-row gap-2 items-stretch">
            {/* GROUP 1: ACTIONS */}
            <div className="bd-panel border-2 border-[#0d1114] p-1.5 flex-[1.3] flex flex-col gap-1 shadow-[3px_4px_0_#050709]">
              <div className="px-1 flex items-center justify-between text-[10px] font-sans font-bold uppercase tracking-[0.18em] text-[#e6c47c]/90">
                <span>Actions</span>
                <span className="text-[9.5px] font-normal tracking-normal text-parchment/60">
                  Domaines Bretons
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 flex-1">
                {/* [1] Basic Attack */}
                {(() => {
                  const basicAttackDomain = activePosture.domain ?? cls.basicAttackDomain;
                  const basicWeakHit = selectedWeaknesses.includes(basicAttackDomain);
                  return (
                    <button
                      type="button"
                      disabled={battle.phase !== 'PLAYER_MENU'}
                      onClick={() => battleController.chooseBasicAttack()}
                      title={`Attaque de base (${COMBAT_DOMAINS[basicAttackDomain].name}) : génère +1 PA.`}
                      className="bd-button px-2 py-1.5 bg-[#20180d] hover:bg-[#312412] border-[#c89b4b]/80 text-left disabled:bg-[#171819] disabled:border-[#3e4246] disabled:text-[#a8adb0] flex flex-col justify-between min-h-[60px]"
                    >
                      <div className="flex items-center justify-between gap-1 text-[10.5px] font-sans font-bold text-[#e6c47c]">
                        <span>[1]</span>
                        <div className="flex items-center gap-1">
                          <DomainPill domainId={basicAttackDomain} compact />
                          <span>+1 PA</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <div className="font-serif text-[11.5px] font-bold text-[#f5ebd4] leading-tight flex items-center gap-1 whitespace-nowrap">
                          <Swords className="w-3.5 h-3.5 text-[#c89b4b] shrink-0" />
                          <span>Attaque</span>
                        </div>
                        {basicWeakHit && (
                          <span className="px-1 bg-[#2b2009] border border-[#f5d88f] text-[8.5px] font-sans font-extrabold uppercase text-[#fde68a]">
                            Faible
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })()}

                {/* [2] [3] [4] Direct Class Skills with Breton Domain Badges & Posture Synergy */}
                {cls.battleSkills.map((sk, idx) => {
                  const locked = rank < (sk.unlockRank ?? 1);
                  const effectiveApCost = Math.max(1, sk.apCost + apCostDelta);
                  const hasDiscount = effectiveApCost < sk.apCost;
                  const noAp = battle.ap < effectiveApCost;
                  const disabled = battle.phase !== 'PLAYER_MENU' || locked || noAp;
                  const hitsKnownWeakness =
                    sk.target !== 'self' && selectedWeaknesses.includes(sk.domain);
                  const synergyNote = sk.postureSynergies?.[activePosture.id];
                  const tooltipParts = [
                    `${sk.name} (${COMBAT_DOMAINS[sk.domain].name})`,
                    sk.description,
                    synergyNote ? `Synergie ${activePosture.shortName} : ${synergyNote}` : null,
                    sk.canInterruptCyan ? 'Interrompt les sorts chargés Cyan.' : null,
                    locked ? `Rang ${sk.unlockRank} requis.` : null,
                    noAp ? `${effectiveApCost} PA requis.` : null,
                  ].filter(Boolean);

                  return (
                    <button
                      key={sk.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => battleController.chooseSkill(sk.id)}
                      title={tooltipParts.join(' — ')}
                      className={`bd-button px-2 py-1.5 text-left flex flex-col justify-between min-h-[60px] ${
                        locked
                          ? 'bg-[#171a1d] border-[#454d54] text-[#b8c0c7] cursor-not-allowed'
                          : noAp
                            ? 'bg-[#161a1d] border-[#4f585e] text-[#c2cbd1] cursor-not-allowed'
                            : disabled
                              ? 'bg-[#151c20] border-[#465c61] text-[#b9cdcc] cursor-not-allowed'
                              : synergyNote
                                ? 'bg-[#10252a] hover:bg-[#173840] border-[#4cf2df]/85 text-[#eefbf9]'
                                : 'bg-[#0e2226] hover:bg-[#16343a] border-[#5ccbc2]/75 text-[#eefbf9]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[10.5px] font-sans font-bold">
                        <span className="flex items-center gap-1">
                          <span className={disabled ? 'text-[#9cb1b5]' : 'text-[#9ce3dc]'}>
                            [{idx + 2}]
                          </span>
                          <DomainPill domainId={sk.domain} compact />
                        </span>
                        <span
                          className={`px-1 border text-[10px] leading-tight shrink-0 ${
                            locked
                              ? 'bg-[#2a2216] border-[#96743c] text-[#ebd198]'
                              : noAp
                                ? 'bg-[#2f1a1b] border-[#b05858] text-[#f5b4b4]'
                                : hasDiscount
                                  ? 'bg-[#0d272c] border-[#4cf2df] text-[#7ef9eb]'
                                  : 'bg-[#1c160c] border-[#c89b4b]/70 text-[#f2c86e]'
                          }`}
                        >
                          {locked ? `R${sk.unlockRank}` : `${effectiveApCost} PA`}
                        </span>
                      </div>

                      <div className="flex items-end justify-between gap-1 mt-0.5">
                        <div
                          className={`font-serif text-[11px] font-bold leading-tight whitespace-normal ${
                            disabled ? 'text-[#d1d7db]' : 'text-[#eefbf9]'
                          }`}
                        >
                          {sk.name}
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          {sk.canInterruptCyan && (
                            <span
                              title="Interrompt les sorts chargés Cyan"
                              className="px-1 bg-[#082b30] border border-[#4cf2df] text-[8.5px] font-sans font-extrabold text-[#7ef9eb]"
                            >
                              ✦
                            </span>
                          )}
                          {hitsKnownWeakness && (
                            <span className="px-1 bg-[#2b2009] border border-[#f5d88f] text-[8.5px] font-sans font-extrabold uppercase text-[#fde68a]">
                              Faible
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* GROUP 2: TACTIQUE */}
            <div className="bd-panel border-2 border-[#0d1114] p-1.5 flex-[1.08] flex flex-col gap-1 min-w-0 shadow-[3px_4px_0_#050709]">
              <div className="px-1 text-[10px] font-sans font-bold uppercase tracking-[0.18em] text-[#9ce3dc]/90">
                Tactique
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1 flex-1">
                {/* [G] Guard */}
                <button
                  type="button"
                  disabled={battle.phase !== 'PLAYER_MENU'}
                  onClick={() => battleController.chooseGuardFocus()}
                  className="bd-button px-1.5 py-1.5 bg-[#12191e] hover:bg-[#1c2831] border-[#64748b]/75 text-left disabled:bg-[#16191c] disabled:border-[#3e4449] disabled:text-[#a9b1b8] flex flex-col justify-between min-h-[60px] min-w-0"
                >
                  <div className="flex items-center justify-between text-[10.5px] font-sans font-bold">
                    <span className="text-[#cbd5e1]">[G]</span>
                    <span className="text-[#7ef2ea]">+2 PA</span>
                  </div>
                  <div className="font-serif text-[11px] font-bold text-[#ece3d0] flex items-center gap-1 whitespace-nowrap">
                    <Shield className="w-3 h-3 text-[#94a3b8] shrink-0" />
                    <span>Garde</span>
                  </div>
                </button>

                {/* [L] Lantern */}
                <button
                  type="button"
                  disabled={battle.phase !== 'PLAYER_MENU' || !canLantern}
                  onClick={() => battleController.chooseLanternHeal()}
                  className="bd-button px-1.5 py-1.5 bg-[#20190c] hover:bg-[#312612] border-[#d9a23b]/75 text-left disabled:bg-[#171819] disabled:border-[#424340] disabled:text-[#b2afa8] flex flex-col justify-between min-h-[60px] min-w-0"
                >
                  <div className="flex items-center justify-between text-[10.5px] font-sans font-bold text-[#f2c86e]">
                    <span>[L]</span>
                    <span>×{lanternCharges}</span>
                  </div>
                  <div className="font-serif text-[11px] font-bold text-[#f5ebd4] flex items-center gap-1 whitespace-nowrap">
                    <Flame className="w-3 h-3 text-[#f2a93b] shrink-0" />
                    <span>Lanterne</span>
                  </div>
                </button>

                {/* [C] Cidre */}
                <button
                  type="button"
                  disabled={battle.phase !== 'PLAYER_MENU' || cidreStock <= 0 || hp >= maxHp}
                  onClick={() => battleController.chooseConsumable('cidre_ker_ys')}
                  className="bd-button px-1.5 py-1.5 bg-[#1b150d] hover:bg-[#2a2114] border-[#b88b3d]/70 text-left disabled:bg-[#171819] disabled:border-[#424340] disabled:text-[#b2afa8] flex flex-col justify-between min-h-[60px] min-w-0"
                >
                  <div className="flex items-center justify-between text-[10.5px] font-sans font-bold text-[#e6c47c]">
                    <span>[C]</span>
                    <span>×{cidreStock}</span>
                  </div>
                  <div className="font-serif text-[11px] font-bold text-[#f2e8d2] flex items-center gap-1 whitespace-nowrap">
                    <FlaskConical className="w-3 h-3 text-[#e5a93c] shrink-0" />
                    <span>Cidre</span>
                  </div>
                </button>

                {/* [V] Alt Consumable */}
                <button
                  type="button"
                  disabled={battle.phase !== 'PLAYER_MENU' || altStock <= 0}
                  onClick={() => battleController.chooseConsumable(altConsumableId)}
                  className="bd-button px-1.5 py-1.5 bg-[#11191d] hover:bg-[#1a282f] border-[#5ccbc2]/60 text-left disabled:bg-[#171a1c] disabled:border-[#41494d] disabled:text-[#aeb6ba] flex flex-col justify-between min-h-[60px] min-w-0"
                >
                  <div className="flex items-center justify-between text-[10.5px] font-sans font-bold text-[#9ce3dc]">
                    <span>[V]</span>
                    <span>×{altStock}</span>
                  </div>
                  <div className="font-serif text-[11px] font-bold text-[#e6dcc8] flex items-center gap-1 whitespace-nowrap">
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
                  title="Fuir le combat (Voile +20, -25% cargaison en cale)"
                  className="bd-button px-1.5 py-1.5 bg-[#261114] hover:bg-[#3a191d] border-[#c44d4d]/75 text-left disabled:bg-[#191516] disabled:border-[#473b3c] disabled:text-[#b5a3a5] flex flex-col justify-between min-h-[60px] min-w-0"
                >
                  <div className="flex items-center justify-between gap-1 text-[10px] font-sans font-bold text-[#fca5a5] whitespace-nowrap">
                    <span>[F]</span>
                    <span>Voile +20</span>
                  </div>
                  <div className="font-serif text-[11px] font-bold text-[#ffd6d6] flex items-center gap-1 whitespace-nowrap">
                    <LogOut className="w-3 h-3 text-[#e05252] shrink-0" />
                    <span>Retraite</span>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
