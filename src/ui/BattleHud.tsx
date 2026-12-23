import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  ChevronLeft,
  Crosshair,
  Flame,
  FlaskConical,
  Gem,
  Lock,
  Music,
  Settings,
  Shield,
  ShieldCheck,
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
import {
  CONSUMABLE_LIST,
  CONSUMABLE_MAX_CARRY,
  CONSUMABLES_CATALOG,
  ConsumableId,
  LANTERN_HEAL_MAX_CHARGES,
} from '../config/consumables';
import { getDifficultyConfig } from '../config/difficulty';
import { getClassWeaponTitle, getWeaponUpgradeStats } from '../config/forging';
import { CLASS_MASTERIES, getRankProgress } from '../config/progression';
import {
  AFFLICTIONS_CATALOG,
  AfflictionId,
  RelicId,
  RELICS_CATALOG,
} from '../config/relics';
import { soundEngine } from '../engine/audio/soundEngine';
import { battleController } from '../engine/battle/battleController';
import {
  subscribeGamepadButtons,
  useInputPrompts,
} from '../engine/input/inputManager';
import { useGameStore } from '../state/gameStore';

function getAfflictionCounterStatus(
  id: AfflictionId,
  heldRelics: ReadonlyArray<RelicId>
): { active: boolean; label: string; relicName: string | null; tooltip: string } {
  const def = AFFLICTIONS_CATALOG[id];
  const matched = def.counterRelics.find((r) => heldRelics.includes(r)) ?? null;
  const relicName = matched ? RELICS_CATALOG[matched].name : null;
  let active = Boolean(matched);
  let label = matched ? (id === 'voile_airain' ? 'Brisé' : 'Mitigé') : '';
  if (!matched && id === 'voile_airain' && heldRelics.length >= 4) {
    active = true;
    label = 'Atténué';
  }
  const suffix = relicName
    ? ` (Relique active : ${relicName})`
    : active && id === 'voile_airain'
    ? ' (4+ reliques : DR divisée par 2)'
    : '';
  return {
    active,
    label,
    relicName,
    tooltip: `${def.name} — ${def.shortEffect} · Contre : ${def.counterHint}${suffix}`,
  };
}

export const BattleHud: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const classId = useGameStore((s) => s.classId);
  const difficulty = useGameStore((s) => s.difficulty);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const xp = useGameStore((s) => s.xp);
  const rank = useGameStore((s) => s.rank);
  const weaponUpgradeTier = useGameStore((s) => s.weaponUpgradeTier);
  const consumables = useGameStore((s) => s.consumables);
  const activeRankUpBanner = useGameStore((s) => s.activeRankUpBanner);
  const battle = useGameStore((s) => s.battle);
  const relics = useGameStore((s) => s.relics);
  const musicMuted = useGameStore((s) => s.musicMuted);
  const audioMuted = useGameStore((s) => s.audioMuted);

  const selectBattleTarget = useGameStore((s) => s.selectBattleTarget);
  const endBattle = useGameStore((s) => s.endBattle);
  const toggleSettings = useGameStore((s) => s.toggleSettings);
  const toggleMusicMuted = useGameStore((s) => s.toggleMusicMuted);
  const toggleAudioMuted = useGameStore((s) => s.toggleAudioMuted);
  const triggerTutorial = useGameStore((s) => s.triggerTutorial);
  const markTutorialSeen = useGameStore((s) => s.markTutorialSeen);

  const { glyph, isGamepad, layout } = useInputPrompts();

  const [skillsOpen, setSkillsOpen] = useState(false);
  const [consumablesOpen, setConsumablesOpen] = useState(false);
  const [menuFocusIdx, setMenuFocusIdx] = useState(0);
  const [subFocusIdx, setSubFocusIdx] = useState(0);
  const [calloutVisible, setCalloutVisible] = useState(false);
  const [rankUpVisible, setRankUpVisible] = useState(false);
  const resultEnteredAtRef = useRef<number>(0);

  // Reset submenus whenever leaving PLAYER_MENU; record timestamp on victory/defeat; trigger combat_defense tutorial on first telegraph
  useEffect(() => {
    if (battle.phase !== 'PLAYER_MENU') {
      setSkillsOpen(false);
      setConsumablesOpen(false);
    } else {
      setMenuFocusIdx(0);
    }
    if (battle.phase === 'ENEMY_TELEGRAPH') {
      triggerTutorial('combat_defense');
    }
    if (battle.phase === 'VICTORY' || battle.phase === 'DEFEAT') {
      resultEnteredAtRef.current = performance.now();
    }
  }, [battle.phase, triggerTutorial]);

  useEffect(() => {
    if (battle.enemyTelegraph?.beatResolved) {
      markTutorialSeen('combat_defense');
    }
  }, [battle.enemyTelegraph?.beatResolved, markTutorialSeen]);

  // Auto-fade Rank-Up banner after ~3.8s
  const rankUpSeq = activeRankUpBanner?.seq ?? 0;
  useEffect(() => {
    if (!rankUpSeq) {
      setRankUpVisible(false);
      return;
    }
    setRankUpVisible(true);
    const timer = window.setTimeout(() => {
      setRankUpVisible(false);
    }, 3800);
    return () => window.clearTimeout(timer);
  }, [rankUpSeq]);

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
        if ((e.code === 'KeyA' || e.code === 'KeyQ') && !skillsOpen && !consumablesOpen) {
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
          if (
            e.code === 'Digit1' ||
            e.code === 'KeyQ' ||
            e.code === 'KeyA' ||
            keyLower === 'a' ||
            keyLower === 'q'
          ) {
            const sk = cls.battleSkills[0];
            if (sk && state.rank >= (sk.unlockRank ?? 1) && b.ap >= sk.apCost) {
              e.preventDefault();
              soundEngine.playUiClick();
              setSkillsOpen(false);
              battleController.chooseSkill(sk.id);
            }
            return;
          }
          if (e.code === 'Digit2' || e.code === 'KeyE' || keyLower === 'e') {
            const sk = cls.battleSkills[1];
            if (sk && state.rank >= (sk.unlockRank ?? 1) && b.ap >= sk.apCost) {
              e.preventDefault();
              soundEngine.playUiClick();
              setSkillsOpen(false);
              battleController.chooseSkill(sk.id);
            }
            return;
          }
          if (
            e.code === 'Digit3' ||
            e.code === 'KeyW' ||
            e.code === 'KeyZ' ||
            keyLower === 'z' ||
            keyLower === 'w'
          ) {
            const sk = cls.battleSkills[2];
            if (sk && state.rank >= (sk.unlockRank ?? 1) && b.ap >= sk.apCost) {
              e.preventDefault();
              soundEngine.playUiClick();
              setSkillsOpen(false);
              battleController.chooseSkill(sk.id);
            }
            return;
          }
          return;
        }

        if (consumablesOpen) {
          if (e.code === 'Escape' || e.code === 'Backspace') {
            e.preventDefault();
            soundEngine.playUiClick();
            setConsumablesOpen(false);
            return;
          }
          const hotkeyOrder: ConsumableId[] = [
            'cidre_ker_ys',
            'baume_tourbe',
            'huile_lanterne',
            'sel_iroise',
          ];
          const digitIdx =
            e.code === 'Digit1'
              ? 0
              : e.code === 'Digit2'
              ? 1
              : e.code === 'Digit3'
              ? 2
              : e.code === 'Digit4'
              ? 3
              : -1;
          if (digitIdx >= 0) {
            const cid = hotkeyOrder[digitIdx];
            const stock = state.consumables[cid] ?? 0;
            const cidreBlocked = cid === 'cidre_ker_ys' && state.hp >= state.maxHp;
            if (stock > 0 && !cidreBlocked) {
              e.preventDefault();
              soundEngine.playUiClick();
              setConsumablesOpen(false);
              battleController.chooseConsumable(cid);
            }
            return;
          }
          return;
        }

        // Main command hotkeys
        const lanternCharges = b.lanternHealChargesLeft ?? LANTERN_HEAL_MAX_CHARGES;
        if (e.code === 'Digit1') {
          e.preventDefault();
          soundEngine.playUiClick();
          battleController.chooseBasicAttack();
        } else if (e.code === 'Digit2' || e.code === 'KeyR' || keyLower === 'r') {
          e.preventDefault();
          soundEngine.playUiClick();
          setConsumablesOpen(false);
          setSkillsOpen(true);
        } else if (e.code === 'Digit3') {
          e.preventDefault();
          soundEngine.playUiClick();
          battleController.chooseGuardFocus();
        } else if (e.code === 'Digit4') {
          if (b.ap >= 1 && state.hp < state.maxHp && lanternCharges > 0) {
            e.preventDefault();
            soundEngine.playUiClick();
            battleController.chooseLanternHeal();
          }
        } else if (e.code === 'Digit5') {
          e.preventDefault();
          soundEngine.playUiClick();
          setSkillsOpen(false);
          setConsumablesOpen(true);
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
  }, [mode, skillsOpen, consumablesOpen, cycleTarget, endBattle]);

  // Gamepad bindings for Battle Mode (D-pad / A / B / X / Y / LB / RB)
  useEffect(() => {
    if (mode !== 'BATTLE') return;

    const consumableOrder: ConsumableId[] = [
      'cidre_ker_ys',
      'baume_tourbe',
      'huile_lanterne',
      'sel_iroise',
    ];

    return subscribeGamepadButtons((button) => {
      const state = useGameStore.getState();
      if (state.mode !== 'BATTLE' || state.settingsOpen) return;

      const b = state.battle;
      const cls = CHARACTER_CLASSES[state.classId];

      if (b.phase === 'VICTORY' || b.phase === 'DEFEAT') {
        if (button === 'A' && performance.now() - resultEnteredAtRef.current > 450) {
          soundEngine.playUiClick();
          endBattle(b.phase === 'VICTORY');
        }
        return;
      }

      if (b.phase === 'PLAYER_QTE' && b.attackQte?.active) {
        if (button === 'A') {
          battleController.triggerAttackQteInput();
        }
        return;
      }

      if (b.phase === 'ENEMY_TELEGRAPH' && b.enemyTelegraph?.active) {
        if (button === 'B') {
          battleController.triggerDefenseInput('dodge');
        } else if (button === 'RB') {
          battleController.triggerDefenseInput('parry');
        }
        return;
      }

      if (b.phase !== 'PLAYER_MENU') return;

      if (button === 'DPAD_LEFT') {
        cycleTarget(-1);
        return;
      }
      if (button === 'DPAD_RIGHT') {
        cycleTarget(1);
        return;
      }

      if (skillsOpen) {
        const count = cls.battleSkills.length;
        if (button === 'B') {
          soundEngine.playUiClick();
          setSkillsOpen(false);
          return;
        }
        if (button === 'DPAD_UP') {
          soundEngine.playUiClick();
          setSubFocusIdx((prev) => (prev - 1 + count) % count);
          return;
        }
        if (button === 'DPAD_DOWN') {
          soundEngine.playUiClick();
          setSubFocusIdx((prev) => (prev + 1) % count);
          return;
        }
        const directIdx =
          button === 'X'
            ? 0
            : button === 'Y'
            ? 1
            : button === 'RB'
            ? 2
            : button === 'A'
            ? subFocusIdx
            : -1;
        if (directIdx >= 0 && directIdx < count) {
          const sk = cls.battleSkills[directIdx];
          if (sk && state.rank >= (sk.unlockRank ?? 1) && b.ap >= sk.apCost) {
            soundEngine.playUiClick();
            setSkillsOpen(false);
            battleController.chooseSkill(sk.id);
          }
        }
        return;
      }

      if (consumablesOpen) {
        const count = consumableOrder.length;
        if (button === 'B') {
          soundEngine.playUiClick();
          setConsumablesOpen(false);
          return;
        }
        if (button === 'DPAD_UP') {
          soundEngine.playUiClick();
          setSubFocusIdx((prev) => (prev - 1 + count) % count);
          return;
        }
        if (button === 'DPAD_DOWN') {
          soundEngine.playUiClick();
          setSubFocusIdx((prev) => (prev + 1) % count);
          return;
        }
        const directIdx =
          button === 'A'
            ? subFocusIdx
            : button === 'X'
            ? 0
            : button === 'Y'
            ? 1
            : button === 'RB'
            ? 2
            : -1;
        if (directIdx >= 0 && directIdx < count) {
          const cid = consumableOrder[directIdx];
          const stock = state.consumables[cid] ?? 0;
          const cidreBlocked = cid === 'cidre_ker_ys' && state.hp >= state.maxHp;
          if (stock > 0 && !cidreBlocked) {
            soundEngine.playUiClick();
            setConsumablesOpen(false);
            battleController.chooseConsumable(cid);
          }
        }
        return;
      }

      const lanternCharges = b.lanternHealChargesLeft ?? LANTERN_HEAL_MAX_CHARGES;
      const canUseLantern = b.ap >= 1 && state.hp < state.maxHp && lanternCharges > 0;

      if (button === 'DPAD_UP') {
        soundEngine.playUiClick();
        setMenuFocusIdx((prev) => (prev - 1 + 5) % 5);
      } else if (button === 'DPAD_DOWN') {
        soundEngine.playUiClick();
        setMenuFocusIdx((prev) => (prev + 1) % 5);
      } else if (button === 'X') {
        soundEngine.playUiClick();
        setConsumablesOpen(false);
        setSubFocusIdx(0);
        setSkillsOpen(true);
      } else if (button === 'B') {
        soundEngine.playUiClick();
        battleController.chooseGuardFocus();
      } else if (button === 'LB') {
        if (canUseLantern) {
          soundEngine.playUiClick();
          battleController.chooseLanternHeal();
        }
      } else if (button === 'Y') {
        soundEngine.playUiClick();
        setSkillsOpen(false);
        setSubFocusIdx(0);
        setConsumablesOpen(true);
      } else if (button === 'A') {
        soundEngine.playUiClick();
        if (menuFocusIdx === 0) {
          battleController.chooseBasicAttack();
        } else if (menuFocusIdx === 1) {
          setConsumablesOpen(false);
          setSubFocusIdx(0);
          setSkillsOpen(true);
        } else if (menuFocusIdx === 2) {
          battleController.chooseGuardFocus();
        } else if (menuFocusIdx === 3) {
          if (canUseLantern) {
            battleController.chooseLanternHeal();
          }
        } else if (menuFocusIdx === 4) {
          setSkillsOpen(false);
          setSubFocusIdx(0);
          setConsumablesOpen(true);
        }
      }
    });
  }, [mode, skillsOpen, consumablesOpen, menuFocusIdx, subFocusIdx, cycleTarget, endBattle]);

  if (mode !== 'BATTLE') return null;

  const cls = CHARACTER_CLASSES[classId];
  const hpPct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
  const livingEnemies = battle.enemies.filter((e) => e.alive);
  const lanternChargesLeft =
    battle.lanternHealChargesLeft ?? LANTERN_HEAL_MAX_CHARGES;
  const canHeal = battle.ap >= 1 && hp < maxHp && lanternChargesLeft > 0;
  const totalConsumables = CONSUMABLE_LIST.reduce(
    (sum, def) => sum + (consumables[def.id] ?? 0),
    0
  );
  const playerAfflictions = battle.playerAfflictions ?? [];
  const letterboxActive = Boolean(battle.letterboxActive);
  const cinematicTitle = battle.cinematicTitle || null;
  const floatingPopups = battle.floatingPopups ?? [];
  const mastery = CLASS_MASTERIES[classId];
  const rewards = battle.lastVictoryRewards ?? null;
  const rankInfo = getRankProgress(xp);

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

  const enemyCount = battle.enemies.length;
  const isTriadHud = enemyCount >= 3;
  const weaponStats = getWeaponUpgradeStats(weaponUpgradeTier);
  const weaponTitle = getClassWeaponTitle(classId, weaponUpgradeTier);

  const targetPopupCounters: Record<'hero' | 'enemy0' | 'enemy1' | 'enemy2', number> = {
    hero: 0,
    enemy0: 0,
    enemy1: 0,
    enemy2: 0,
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
                ? {
                    left: enemyCount <= 1 ? '50%' : enemyCount >= 3 ? '25%' : '35%',
                    top: `calc(40% - ${yOffsetPx}px)`,
                  }
                : popup.target === 'enemy1'
                ? {
                    left: enemyCount >= 3 ? '50%' : '65%',
                    top: `calc(40% - ${yOffsetPx}px)`,
                  }
                : popup.target === 'enemy2'
                ? { left: '75%', top: `calc(40% - ${yOffsetPx}px)` }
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

      {/* Crisp Parry-Flash Border Polish */}
      {(tele?.beatOutcome === 'parry' ||
        (calloutVisible && battle.callout?.tone === 'gold')) && (
        <div className="pointer-events-none fixed inset-0 z-40 border-[3px] border-[#f2d68d]/75 shadow-[inset_0_0_48px_rgba(230,196,124,0.45)] transition-opacity duration-200" />
      )}

      {/* RANK-UP CELEBRATION BANNER / TOAST */}
      {activeRankUpBanner && (
        <div
          key={`battle-rankup-${activeRankUpBanner.seq}`}
          className={`pointer-events-none fixed left-1/2 -translate-x-1/2 z-[60] ${
            battle.phase === 'VICTORY' || battle.phase === 'DEFEAT'
              ? 'top-3'
              : 'top-[228px]'
          } transition-all duration-500 ease-out ${
            rankUpVisible
              ? 'opacity-100 translate-y-0 scale-100'
              : 'opacity-0 -translate-y-2 scale-95'
          }`}
        >
          <div className="px-7 py-2 bg-[#17120a]/95 border border-[#c89b4b] shadow-[0_0_24px_rgba(200,155,75,0.5)] text-center">
            <div className="flex items-center justify-center gap-1.5 text-[10px] font-sans font-extrabold uppercase tracking-[0.22em] text-[#5ccbc2]">
              <Award className="w-3.5 h-3.5 text-[#e6c47c]" />
              <span>
                {/rang/i.test(activeRankUpBanner.title)
                  ? 'Montée en puissance'
                  : `Rang ${activeRankUpBanner.rank} atteint`}
              </span>
            </div>
            <div className="font-serif text-base md:text-lg font-extrabold uppercase tracking-[0.14em] text-[#f2d68d] whitespace-nowrap">
              {activeRankUpBanner.title}
            </div>
            <div className="text-[11px] font-body italic text-[#ece3d0]/90">
              {activeRankUpBanner.subtitle}
            </div>
          </div>
        </div>
      )}

      {/* TOP BAR: Turn Counter | Enemy & Boss Status Cards | Quick Audio/Settings */}
      <div
        className={`relative z-10 flex items-start justify-between gap-3 transition-all duration-300 ${
          letterboxActive ? 'opacity-20 -translate-y-2 pointer-events-none' : 'opacity-100'
        }`}
      >
        {/* Turn Badge + Difficulty Badge + Player Afflictions & Buffs */}
        <div className="pointer-events-auto flex flex-col gap-1 max-w-[235px]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="-skew-x-6 px-3.5 py-1.5 bg-[#0b0e10]/90 border border-[#c89b4b]/55 shadow-[3px_4px_12px_rgba(0,0,0,0.85)] w-fit">
              <div className="skew-x-6 flex items-center gap-2.5">
                <Swords className="w-4 h-4 text-[#c89b4b] shrink-0" />
                <div>
                  <div className="font-serif text-xs font-extrabold uppercase tracking-[0.2em] text-[#c89b4b] leading-none">
                    Tour {battle.turnNumber}
                  </div>
                  <div className="text-[10.5px] font-sans uppercase tracking-wider text-[#dcd3c0]/80 mt-0.5">
                    {phaseLabel}
                  </div>
                </div>
              </div>
            </div>

            <span
              title={getDifficultyConfig(difficulty).description}
              className={`px-2 py-1 text-[9.5px] font-sans font-extrabold uppercase tracking-[0.16em] border shadow-[2px_3px_8px_rgba(0,0,0,0.85)] ${
                difficulty === 'annwn'
                  ? 'bg-[#361114]/95 border-[#e06666]/80 text-[#fca5a5]'
                  : difficulty === 'recit'
                  ? 'bg-[#0e2326]/95 border-[#5ccbc2]/65 text-[#9ce3dc]'
                  : 'bg-[#1c160c]/95 border-[#c89b4b]/60 text-[#e6c47c]'
              }`}
            >
              {getDifficultyConfig(difficulty).label}
            </span>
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

          {/* Active Player Regional Affliction Badges */}
          {playerAfflictions.length > 0 && (
            <div className="flex flex-col gap-1 pt-0.5">
              {playerAfflictions.map((affId) => {
                const def = AFFLICTIONS_CATALOG[affId];
                const status = getAfflictionCounterStatus(affId, relics);
                return (
                  <div
                    key={affId}
                    title={status.tooltip}
                    className={`px-2 py-0.5 border text-[9.5px] font-sans flex items-center gap-1.5 w-fit shadow-[0_2px_8px_rgba(0,0,0,0.85)] ${
                      status.active
                        ? 'bg-[#0e2022]/95 border-[#5ccbc2]/75 text-[#9ce3dc]'
                        : 'bg-[#1b0e12]/95 border-[#8f3842]/75 text-[#f0d8dc]'
                    }`}
                  >
                    {status.active ? (
                      <ShieldCheck className="w-3 h-3 text-[#5ccbc2] shrink-0" />
                    ) : (
                      <span
                        className="w-2 h-2 rounded-full shrink-0 border border-black"
                        style={{ backgroundColor: def.accentColor }}
                      />
                    )}
                    <span className="font-bold whitespace-nowrap">{def.name}</span>
                    {status.active && (
                      <span className="px-1 py-[0.5px] bg-[#5ccbc2]/20 border border-[#5ccbc2]/50 text-[8.5px] uppercase font-bold text-[#7de0d8]">
                        {status.label}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Active Player Marked by Voile Pill (Lame-Brume synergy) */}
          {(battle.playerMarkedTurns ?? 0) > 0 && (
            <div
              title="Marqué par le Voile : Lame-Brume enchaîne une feinte supplémentaire · Purgé par Baume de Tourbe ou Vague d'Iroise."
              className="px-2 py-0.5 bg-[#260e1f]/95 border border-[#c084fc]/75 text-[9.5px] font-sans font-bold text-[#e9d5ff] flex items-center gap-1 w-fit shadow-[0_2px_8px_rgba(0,0,0,0.85)]"
            >
              <Crosshair className="w-3 h-3 text-[#d8b4fe] shrink-0" />
              <span>Marqué · {battle.playerMarkedTurns}t</span>
            </div>
          )}

          {/* Active Lantern Oil Boost Pill */}
          {(battle.lanternOilBoostTurns ?? 0) > 0 && (
            <div
              title="Huile de Lanterne active : fenêtres de QTE & Parade élargies."
              className="px-2 py-0.5 bg-[#241b0b]/95 border border-[#c89b4b]/70 text-[9.5px] font-sans font-bold text-[#f0d388] flex items-center gap-1 w-fit"
            >
              <Flame className="w-3 h-3 text-[#c89b4b] shrink-0" />
              <span>Huile · {battle.lanternOilBoostTurns}t</span>
            </div>
          )}
        </div>

        {/* Enemy & Boss Status Cards (responsive 1, 2, or 3 slots without 1280x720 overflow) */}
        <div
          className={`pointer-events-auto flex flex-col items-center gap-1.5 flex-1 ${
            isTriadHud ? 'max-w-4xl' : 'max-w-3xl'
          }`}
        >
          <div
            className={`flex flex-wrap items-stretch justify-center ${
              isTriadHud ? 'gap-2' : 'gap-2.5'
            } w-full`}
          >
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
              const armorDef =
                enemy.alive && enemy.armorActive && enemy.armorKind
                  ? AFFLICTIONS_CATALOG[enemy.armorKind]
                  : null;
              const armorCounter =
                enemy.alive && enemy.armorActive && enemy.armorKind
                  ? getAfflictionCounterStatus(enemy.armorKind, relics)
                  : null;
              const guardProtector =
                enemy.alive && enemy.guardedById
                  ? battle.enemies.find((e) => e.id === enemy.guardedById && e.alive) ?? null
                  : null;
              const guardedAlly =
                enemy.alive && enemy.guardingAllyId && !enemy.broken
                  ? battle.enemies.find((e) => e.id === enemy.guardingAllyId && e.alive) ?? null
                  : null;
              const lameChainReady =
                enemy.alive &&
                !enemy.broken &&
                enemy.archetypeId === 'lame_brume' &&
                enemy.intentKind !== 'chant_bolster' &&
                enemy.intentKind !== 'guard_stance' &&
                ((battle.playerMarkedTurns ?? 0) > 0 || playerAfflictions.length > 0);
              const hasSynergyBadges =
                enemy.alive &&
                (enemy.shieldHp > 0 ||
                  enemy.bolsteredTurns > 0 ||
                  Boolean(guardProtector) ||
                  Boolean(guardedAlly));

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
                      ? isTriadHud
                        ? 'min-w-[215px] max-w-[280px] flex-[1.25] px-2.5 py-1.5'
                        : 'min-w-[270px] max-w-[355px] flex-[1.45] px-3 py-1.5'
                      : isTriadHud
                      ? 'min-w-[175px] max-w-[235px] flex-1 px-2.5 py-1.5'
                      : 'min-w-[205px] max-w-[260px] flex-1 px-3 py-1.5'
                  } border transition-all duration-150 ${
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
                    <div className="flex items-center justify-between gap-2 mb-1 pb-0.5 border-b border-[#c89b4b]/25">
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
                  <div className="flex items-center justify-between gap-1.5 mb-0.5">
                    <div className="flex items-center gap-1 min-w-0">
                      {isSelected && (
                        <Crosshair
                          className={`w-3.5 h-3.5 shrink-0 animate-pulse ${
                            isBossP2 ? 'text-[#f87171]' : 'text-[#c89b4b]'
                          }`}
                        />
                      )}
                      <span
                        className={`font-serif font-bold truncate ${
                          isBossCard
                            ? isTriadHud
                              ? 'text-[13px] text-[#f0e5d0]'
                              : 'text-[14.5px] text-[#f0e5d0]'
                            : isTriadHud
                            ? 'text-[12.5px] text-[#e2d9c6]'
                            : 'text-sm text-[#e2d9c6]'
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

                  {/* Enemy Armor & V15 Synergy Status Strip */}
                  {(armorDef || hasSynergyBadges) && (
                    <div className="flex flex-wrap items-center gap-1 mb-1">
                      {armorDef && armorCounter && (
                        <span
                          title={armorCounter.tooltip}
                          className={`inline-flex items-center gap-1 px-1.5 py-[1px] border text-[8.5px] font-sans font-bold ${
                            armorCounter.active
                              ? 'bg-[#0e2224]/95 border-[#5ccbc2]/70 text-[#86ded6]'
                              : 'bg-[#1c1310]/95 border-[#c89b4b]/60 text-[#f0d388]'
                          }`}
                        >
                          {armorCounter.active ? (
                            <ShieldCheck className="w-2.5 h-2.5 text-[#5ccbc2] shrink-0" />
                          ) : (
                            <Shield className="w-2.5 h-2.5 shrink-0" style={{ color: armorDef.accentColor }} />
                          )}
                          <span className="whitespace-nowrap">{armorDef.name}</span>
                          {armorCounter.active && (
                            <span className="text-[8px] uppercase text-[#5ccbc2]">
                              · {armorCounter.label}
                            </span>
                          )}
                        </span>
                      )}
                      {enemy.alive && enemy.shieldHp > 0 && (
                        <span
                          title="Égide Spectrale : absorbe les dégâts PV (brisée par Posture ou Sel d'Iroise)."
                          className="inline-flex items-center gap-0.5 px-1.5 py-[1px] bg-[#1c1328]/95 border border-[#b48cff]/70 text-[8.5px] font-sans font-bold text-[#d8c4ff] whitespace-nowrap"
                        >
                          <Shield className="w-2.5 h-2.5 text-[#c084fc] shrink-0" />
                          Bouclier +{Math.round(enemy.shieldHp)}
                        </span>
                      )}
                      {enemy.alive && enemy.bolsteredTurns > 0 && (
                        <span
                          title="Exalté par le Hurleur du Voile : +20% dégâts d'attaque."
                          className="inline-flex items-center gap-0.5 px-1.5 py-[1px] bg-[#2a1228]/95 border border-[#d988ff]/75 text-[8.5px] font-sans font-bold text-[#f0c4ff] whitespace-nowrap"
                        >
                          <Sparkles className="w-2.5 h-2.5 text-[#e879f9] shrink-0" />
                          Exalté {enemy.bolsteredTurns}t
                        </span>
                      )}
                      {guardProtector && (
                        <span
                          title={`Protégé par ${guardProtector.name} : les frappes ciblées sont interceptées jusqu'à brisure ou défaite du Garde-Cairn.`}
                          className="inline-flex items-center gap-0.5 px-1.5 py-[1px] bg-[#261b0b]/95 border border-[#e8aa46]/80 text-[8.5px] font-sans font-bold text-[#f5d088] whitespace-nowrap"
                        >
                          <ShieldCheck className="w-2.5 h-2.5 text-[#e8aa46] shrink-0" />
                          Protégé
                        </span>
                      )}
                      {guardedAlly && (
                        <span
                          title={`Garde-Cairn actif : intercepte les frappes ciblées destinées à ${guardedAlly.name}.`}
                          className="inline-flex items-center gap-0.5 px-1.5 py-[1px] bg-[#24190a]/95 border border-[#c89b4b]/80 text-[8.5px] font-sans font-bold text-[#e6c47c] whitespace-nowrap"
                        >
                          <Shield className="w-2.5 h-2.5 text-[#c89b4b] shrink-0" />
                          Garde-Cairn
                        </span>
                      )}
                    </div>
                  )}

                  {/* Deep Blood-Crimson HP Bar */}
                  <div className="space-y-0.5 mb-1">
                    <div className="flex justify-between text-[10px] font-sans text-[#cfc6b4]/70">
                      <span>Essence</span>
                      <span className="tabular-nums">
                        {Math.max(0, Math.round(enemy.hp))} / {enemy.maxHp}
                      </span>
                    </div>
                    <div
                      className={`${
                        isBossCard ? 'h-2.5' : 'h-2'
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
                    <div className="mt-1 pt-1 border-t border-parchment/10 flex items-center justify-between text-[10px] font-sans text-[#c4bcab]/65">
                      <span className="truncate">
                        {enemy.broken
                          ? 'Étourdi — passe son tour'
                          : enemy.intentName}
                      </span>
                      {!enemy.broken && (
                        <span
                          className={`font-semibold shrink-0 ml-1 ${
                            enemy.intentKind === 'chant_bolster'
                              ? 'text-[#d8b4fe]'
                              : enemy.intentKind === 'guard_stance'
                              ? 'text-[#f0c870]'
                              : lameChainReady
                              ? 'text-[#7df7ff]'
                              : 'text-[#c89b4b]/90'
                          }`}
                        >
                          {enemy.intentKind === 'chant_bolster'
                            ? 'Soutien'
                            : enemy.intentKind === 'guard_stance'
                            ? 'Garde'
                            : lameChainReady
                            ? `${enemy.intentBeats + 1} coups · Feinte`
                            : `${enemy.intentBeats} ${enemy.intentBeats > 1 ? 'coups' : 'coup'}`}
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
              {isGamepad ? (
                <>
                  Pressez{' '}
                  <kbd className="text-[#c89b4b] font-bold">
                    {glyph('target_prev')} · {glyph('target_next')}
                  </kbd>{' '}
                  pour changer de cible
                </>
              ) : (
                <>
                  Cliquez un spectre ou pressez{' '}
                  <kbd className="text-[#c89b4b] font-bold">Tab</kbd> /{' '}
                  <kbd className="text-[#c89b4b] font-bold">
                    {layout === 'qwerty' ? 'A·D' : 'Q·D'}
                  </kbd>{' '}
                  pour changer de cible
                </>
              )}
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
                {glyph('qte')}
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
                  {glyph('qte')}
                </kbd>
                {!isGamepad && (
                  <>
                    {' '}
                    ou <strong>Clic G</strong>
                  </>
                )}{' '}
                à l&apos;alignement
              </span>
            </div>
          </div>
        </div>
      )}

      {/* REAL-TIME DEFENSE TELEGRAPH BAR (Gold Parryable vs. Blazing Crimson Unblockable!) */}
      {battle.phase === 'ENEMY_TELEGRAPH' && tele && tele.active && (
        <div className="pointer-events-auto fixed left-1/2 bottom-28 md:bottom-32 -translate-x-1/2 z-30 w-[92vw] max-w-lg">
          <div
            className={`px-4 py-3 border space-y-2 transition-all duration-100 ${
              tele.strikeFlashActive
                ? isCrimsonUnblockable
                  ? 'bg-[#2a0a0d]/95 border-[#fef2f2] shadow-[0_0_38px_rgba(255,90,90,0.95),inset_0_0_16px_rgba(254,202,202,0.35)]'
                  : 'bg-[#1a150b]/95 border-[#fef08a] shadow-[0_0_32px_rgba(254,240,138,0.85),inset_0_0_14px_rgba(254,240,138,0.28)]'
                : tele.feintStutterActive
                ? 'bg-[#1a1308]/95 border-[#f59e0b] shadow-[0_0_30px_rgba(245,158,11,0.65),0_8px_28px_rgba(4,6,8,0.95)]'
                : isCrimsonUnblockable
                ? 'bg-[#1a080a]/95 border-[#dc2626] shadow-[0_0_32px_rgba(220,38,38,0.55),0_8px_28px_rgba(4,6,8,0.96)]'
                : 'bg-[#0b0e10]/95 border-[#c89b4b]/65 shadow-[0_8px_28px_rgba(4,6,8,0.94)]'
            }`}
          >
            {/* Unmistakable Crimson Unblockable Warning Header */}
            {isCrimsonUnblockable && (
              <div className="flex items-center justify-center gap-2 px-3 py-1 bg-[#dc2626] text-white font-serif text-xs font-extrabold uppercase tracking-[0.16em] border border-black animate-pulse">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>ATTAQUE DU VOILE — ESQUIVEZ [{glyph('dodge')}] ! (IMPARABLE)</span>
              </div>
            )}

            {/* Attack Header & Beat Pips */}
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center flex-wrap gap-1.5">
                  <span
                    className={`text-[10px] font-sans uppercase tracking-[0.18em] font-semibold ${
                      isCrimsonUnblockable ? 'text-[#f87171]' : 'text-[#cf6969]'
                    }`}
                  >
                    Assaut de {teleEnemy?.name ?? 'Spectre'}
                  </span>
                  {tele.tierLabel && (
                    <span className="px-1.5 py-[0.5px] bg-[#14181b] border border-[#4a5256] text-[8.5px] font-sans uppercase tracking-wider font-bold text-[#d8cfbe]/85">
                      {tele.tierLabel}
                    </span>
                  )}
                  {tele.feintBeat && (
                    <span
                      className={`px-1.5 py-[0.5px] border text-[8.5px] font-sans font-extrabold uppercase tracking-wider ${
                        tele.feintStutterActive
                          ? 'bg-amber-500 text-[#090c0e] border-amber-200 animate-pulse shadow-[0_0_12px_rgba(245,158,11,0.9)]'
                          : 'bg-[#2a1d09]/95 text-amber-300 border-amber-500/75 animate-pulse'
                      }`}
                    >
                      FEINTE · RETARD
                    </span>
                  )}
                </div>
                <div className="font-serif text-base font-bold text-[#e6dcc8] leading-tight">
                  {tele.attackName}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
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
                            ? 'bg-[#ef4444] scale-110 shadow-[0_0_12px_#ef4444]'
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
                tele.feintStutterActive
                  ? 'border-amber-400'
                  : isCrimsonUnblockable
                  ? 'border-[#dc2626]'
                  : 'border-[#32393c]'
              }`}
            >
              {/* Tension fill up to cursor */}
              <div
                className={`absolute inset-y-0 left-0 ${
                  tele.feintStutterActive
                    ? 'bg-gradient-to-r from-[#2e1e08]/75 to-amber-500/75'
                    : isCrimsonUnblockable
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

              {/* Amber Feint Stutter Tick at 45% */}
              {tele.feintBeat && (
                <div
                  className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex items-center justify-center"
                  style={{ left: '45%' }}
                >
                  <div
                    className={`w-3.5 h-3.5 rotate-45 border border-black transition-all duration-100 ${
                      tele.feintStutterActive
                        ? 'bg-amber-300 scale-125 shadow-[0_0_16px_rgba(245,158,11,1)]'
                        : 'bg-amber-500/85 shadow-[0_0_8px_rgba(245,158,11,0.6)]'
                    }`}
                  />
                </div>
              )}

              {/* Sweeping Cursor Needle */}
              <div
                className={`absolute inset-y-0 w-2 -translate-x-1/2 border border-black z-20 ${
                  tele.feintStutterActive
                    ? 'bg-amber-200 shadow-[0_0_14px_#f59e0b]'
                    : teleInParry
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
                <span>[{glyph('dodge')}] Esquive</span>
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
                    <span>[{glyph('parry')}] Parade</span>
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
              ) : tele.feintStutterActive ? (
                <span className="text-amber-300 font-semibold">
                  Feinte en cours — attendez la reprise avant de parer ou esquiver !
                </span>
              ) : isCrimsonUnblockable ? (
                <span className="text-[#fca5a5]">
                  L&apos;aura <strong className="text-[#ef4444]">écarlate</strong> brise toute garde —{' '}
                  <strong className="text-[#5ccbc2]">Esquivez [{glyph('dodge')}]</strong> dans la zone cyan !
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
          <div className="bd-panel-parchment w-full max-w-md px-6 py-5 text-center space-y-3.5 border-[#c89b4b]/75">
            <div className="text-[11px] font-sans uppercase tracking-[0.26em] text-[#c89b4b]">
              {battle.phase === 'VICTORY'
                ? battle.isBossEncounter
                  ? "Le Glas d'Ys s'apaise"
                  : battle.encounterKind === 'sea_guardian'
                  ? "Les Abysses d'Iroise reculent"
                  : 'Le Voile Recule'
                : 'Rappel de la Lanterne'}
            </div>
            <h2
              className={`font-serif text-2xl sm:text-3xl font-extrabold uppercase tracking-wider ${
                battle.phase === 'VICTORY'
                  ? 'text-[#d8b16a] drop-shadow-[0_2px_0_rgba(0,0,0,0.95)]'
                  : 'text-[#cf6969] drop-shadow-[0_2px_0_rgba(0,0,0,0.95)]'
              }`}
            >
              {battle.phase === 'VICTORY'
                ? battle.isBossEncounter
                  ? 'Sonneur Englouti Vaincu'
                  : battle.encounterKind === 'sea_guardian'
                  ? 'Vigie des Abysses Apaisée'
                  : 'Victoire sur le Voile'
                : 'Souffle Rompu'}
            </h2>
            <p className="text-sm font-body text-[#ddd4c1]/85 leading-snug">
              {battle.phase === 'VICTORY'
                ? battle.isBossEncounter
                  ? "La cloche d'airain s'effondre dans la brume de Crozon. L'Éclat du Menhir pulse désormais dans votre besace."
                  : battle.encounterKind === 'sea_guardian'
                  ? "La bouée-cloche engloutie se tait dans le ressac. L'Essence d'Ys arrachée aux récifs rejoint votre besace avant le retour en barque."
                  : "Les Spectres de l'Annwn se dissolvent dans la bruine de Crozon. Votre maîtrise du rythme runique a brisé l'emprise d'Ys."
                : "La lueur de votre lanterne vous ramène au sanctuaire le plus proche (Katell, Taverne ou Frère Ronan)."}
            </p>

            {/* Victory Rewards Summary */}
            {battle.phase === 'VICTORY' && rewards && (
              <div className="bg-[#0b0e10]/90 border border-[#c89b4b]/45 p-3 space-y-2 text-left">
                <div className="flex items-center justify-between gap-2 text-xs font-sans">
                  <span className="uppercase tracking-wider text-parchment/70 font-semibold">
                    {rewards.firstClear ? 'Première purification' : 'Épreuve rejouée'}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {(rewards.essenceYsGained ?? 0) > 0 && (
                      <span className="px-1.5 py-0.5 bg-[#1b1428] border border-[#b48cff]/65 text-[10.5px] font-extrabold text-[#d8c4ff] tabular-nums">
                        +{rewards.essenceYsGained} Essence d&apos;Ys
                      </span>
                    )}
                    <span
                      className={`font-extrabold tabular-nums ${
                        rewards.xpGained > 0 ? 'text-[#5ccbc2]' : 'text-parchment/55'
                      }`}
                    >
                      {rewards.xpGained > 0 ? `+${rewards.xpGained} XP` : '0 XP (déjà purifié)'}
                    </span>
                  </div>
                </div>

                {rewards.rankedUpFrom !== null &&
                  rewards.rankedUpTo !== null &&
                  rewards.rankedUpTo > rewards.rankedUpFrom && (
                    <div className="px-2.5 py-1.5 bg-[#241b0c]/95 border border-[#c89b4b] flex items-center justify-between gap-2 text-xs font-sans text-[#f2d68d]">
                      <span className="flex items-center gap-1.5 font-bold uppercase tracking-wider">
                        <Award className="w-4 h-4 text-[#e6c47c] shrink-0" />
                        Rang {rewards.rankedUpFrom} → Rang {rewards.rankedUpTo} !
                      </span>
                      <span className="text-[10px] text-[#7de0d8]">
                        {rewards.rankedUpTo >= 5 && rewards.rankedUpFrom < 5
                          ? 'Maîtrise débloquée !'
                          : rewards.rankedUpTo >= 3 && rewards.rankedUpFrom < 3
                          ? '3e compétence débloquée !'
                          : '+8% PV · +6% ATQ'}
                      </span>
                    </div>
                  )}

                {rewards.droppedConsumables.length > 0 && (
                  <div className="space-y-1 pt-0.5">
                    <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60">
                      Provisions récupérées
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {rewards.droppedConsumables.map((cid, i) => {
                        const def = CONSUMABLES_CATALOG[cid];
                        return (
                          <span
                            key={`${cid}-${i}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#121619] border border-[#3e484d] text-[10.5px] font-sans text-[#ece3d0]"
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: def.accentColor }}
                            />
                            {def.name}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="pt-1 border-t border-parchment/10 flex items-center justify-between text-[10.5px] font-sans text-parchment/65 tabular-nums">
                  <span>Vitalité conservée : {Math.max(1, Math.round(hp))}/{maxHp} PV</span>
                  <span>
                    {rankInfo.nextRankXp !== null
                      ? `Rang ${rank} · ${rankInfo.xp}/${rankInfo.nextRankXp} XP`
                      : `Rang ${rank} (MAX)`}
                  </span>
                </div>
              </div>
            )}

            {/* Defeat Clean Respawn Notice */}
            {battle.phase === 'DEFEAT' && (
              <div className="bg-[#120b0d]/90 border border-[#8f3842]/60 p-3 text-xs font-sans text-[#e6d6d8] space-y-1">
                <div className="font-bold uppercase tracking-wider text-[#f2b3b8] text-[10.5px]">
                  Retour au sanctuaire le plus proche
                </div>
                <p className="text-[11.5px] font-body text-parchment/80 leading-snug">
                  75% de vos PV restaurés · Provisions de base rechargées · Aucune perte d&apos;XP ni
                  de relique.
                </p>
              </div>
            )}

            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  endBattle(battle.phase === 'VICTORY');
                }}
                className="bd-button px-6 py-2.5 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-sm uppercase tracking-wider"
              >
                Poursuivre l&apos;exploration [{glyph('confirm')}]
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
        <div className="pointer-events-auto w-full max-w-[460px] space-y-1.5">
          {/* Miniature Relics d'Ys Strip */}
          {relics.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 pl-1">
              {relics.map((rid) => {
                const def = RELICS_CATALOG[rid];
                return (
                  <span
                    key={rid}
                    title={`${def.name} — ${def.shortEffect}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#12100b]/90 border border-[#c89b4b]/55 text-[10px] font-sans font-semibold text-[#e6c47c] shadow-[0_2px_6px_rgba(0,0,0,0.85)] whitespace-nowrap"
                  >
                    <Gem className="w-2.5 h-2.5 text-[#c89b4b] shrink-0" />
                    <span className="whitespace-nowrap">{def.name}</span>
                  </span>
                );
              })}
            </div>
          )}

          <div className="-skew-x-3 w-full max-w-[315px] px-4 py-3 space-y-2.5 bg-[#0b0e10]/90 border border-[#3e4548] shadow-[4px_5px_14px_rgba(4,6,8,0.9)]">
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
                    <div className="flex items-center gap-1.5 text-[10px] font-sans uppercase tracking-wider text-[#bfb7a6]/60 truncate">
                      <span className="truncate">{cls.subtitle}</span>
                      <span className="px-1 py-[0.5px] bg-[#21190c] border border-[#c89b4b]/60 text-[8.5px] font-bold text-[#f0d388] tabular-nums shrink-0">
                        Rang {rank}
                      </span>
                      {weaponUpgradeTier > 0 && (
                        <span
                          title={`${weaponTitle} (+${weaponStats.atkBonus} ATQ · +${weaponStats.breakBonus} Brisure)`}
                          className="px-1 py-[0.5px] bg-[#102226] border border-[#5ccbc2]/70 text-[8.5px] font-extrabold text-[#7de0d8] tabular-nums shrink-0"
                        >
                          +{weaponUpgradeTier}
                        </span>
                      )}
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
        <div className="pointer-events-auto flex flex-col items-end gap-1.5 min-w-[270px] sm:min-w-[330px]">
          {battle.phase === 'PLAYER_MENU' && !skillsOpen && !consumablesOpen && (
            <div className="flex flex-col items-end gap-1.5 w-full">
              {/* [1 / A] Basic Attack */}
              <button
                type="button"
                onMouseEnter={() => setMenuFocusIdx(0)}
                onClick={() => {
                  soundEngine.playUiClick();
                  battleController.chooseBasicAttack();
                }}
                className={`bd-button group -skew-x-6 w-[290px] sm:w-[320px] px-3.5 py-2 bg-gradient-to-r from-[#0d1114]/95 to-[#161c1f]/95 hover:from-[#1f1911] hover:to-[#2d2316] border-[#c89b4b]/65 text-left ${
                  isGamepad && menuFocusIdx === 0 ? 'ring-1 ring-[#f2d68d]' : ''
                }`}
              >
                <div className="skew-x-6 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="min-w-[24px] h-6 px-1 bg-[#c89b4b] text-[#090c0e] font-sans font-extrabold text-xs border border-black flex items-center justify-center shrink-0">
                      {glyph('battle_attack')}
                    </span>
                    <div>
                      <div className="font-serif text-[13px] font-extrabold uppercase tracking-wider text-[#e2d9c6] group-hover:text-[#dfc083] leading-tight">
                        Attaque
                      </div>
                      <div className="text-[10.5px] font-sans text-[#c4bcab]/70 leading-tight">
                        +1 Élan · QTE d&apos;impact critique
                      </div>
                    </div>
                  </div>
                  <Swords className="w-4 h-4 text-[#c89b4b] shrink-0" />
                </div>
              </button>

              {/* [2 / X] Compétences Runiques */}
              <button
                type="button"
                onMouseEnter={() => setMenuFocusIdx(1)}
                onClick={() => {
                  soundEngine.playUiClick();
                  setConsumablesOpen(false);
                  setSubFocusIdx(0);
                  setSkillsOpen(true);
                }}
                className={`bd-button group -skew-x-6 mr-1.5 w-[290px] sm:w-[320px] px-3.5 py-2 bg-gradient-to-r from-[#0b1114]/95 to-[#102024]/95 hover:from-[#13262a] hover:to-[#183338] border-[#5ccbc2]/65 text-left ${
                  isGamepad && menuFocusIdx === 1 ? 'ring-1 ring-[#7de0d8]' : ''
                }`}
              >
                <div className="skew-x-6 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="min-w-[24px] h-6 px-1 bg-[#5ccbc2] text-[#090c0e] font-sans font-extrabold text-xs border border-black flex items-center justify-center shrink-0">
                      {glyph('battle_skill')}
                    </span>
                    <div className="min-w-0">
                      <div className="font-serif text-[13px] font-extrabold uppercase tracking-wider text-[#e2d9c6] group-hover:text-[#86ded6] leading-tight">
                        Compétences Runiques
                      </div>
                      <div className="text-[10.5px] font-sans text-[#5ccbc2]/80 truncate leading-tight">
                        {cls.battleSkills.length} arts ·{' '}
                        {rank >= 5
                          ? `Maîtrise ${mastery.name}`
                          : rank >= 3
                          ? '3e art débloqué'
                          : '3e art au Rang 3'}
                      </div>
                    </div>
                  </div>
                  <Sparkles className="w-4 h-4 text-[#5ccbc2] shrink-0" />
                </div>
              </button>

              {/* [3 / B] Garde & Focus */}
              <button
                type="button"
                onMouseEnter={() => setMenuFocusIdx(2)}
                onClick={() => {
                  soundEngine.playUiClick();
                  battleController.chooseGuardFocus();
                }}
                className={`bd-button group -skew-x-6 mr-3 w-[290px] sm:w-[320px] px-3.5 py-2 bg-[#0c1013]/95 hover:bg-[#171e22] border-[#424a4d] text-left ${
                  isGamepad && menuFocusIdx === 2 ? 'ring-1 ring-[#e6dcc8]' : ''
                }`}
              >
                <div className="skew-x-6 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="min-w-[24px] h-6 px-1 bg-[#2c3337] text-[#e2d9c6] font-sans font-extrabold text-xs border border-black flex items-center justify-center shrink-0">
                      {glyph('battle_guard')}
                    </span>
                    <div>
                      <div className="font-serif text-[13px] font-extrabold uppercase tracking-wider text-[#e2d9c6] group-hover:text-[#c89b4b] leading-tight">
                        Garde &amp; Focus
                      </div>
                      <div className="text-[10.5px] font-sans text-[#c4bcab]/70 leading-tight">
                        +2 Élan · Défense renforcée
                      </div>
                    </div>
                  </div>
                  <Shield className="w-4 h-4 text-[#b7b0a0] shrink-0" />
                </div>
              </button>

              {/* [4 / LB] Lanterne d'Ys */}
              <button
                type="button"
                disabled={!canHeal}
                onMouseEnter={() => setMenuFocusIdx(3)}
                onClick={() => {
                  if (!canHeal) return;
                  soundEngine.playUiClick();
                  battleController.chooseLanternHeal();
                }}
                className={`bd-button group -skew-x-6 mr-4 w-[290px] sm:w-[320px] px-3.5 py-2 text-left ${
                  canHeal
                    ? 'bg-[#0e1112]/95 hover:bg-[#221a10] border-[#c89b4b]/45'
                    : 'bg-[#090c0e]/75 border-[#1e2326] opacity-40 cursor-not-allowed'
                } ${isGamepad && menuFocusIdx === 3 ? 'ring-1 ring-[#c89b4b]' : ''}`}
              >
                <div className="skew-x-6 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="min-w-[24px] h-6 px-1 bg-[#9b7637] text-[#090c0e] font-sans font-extrabold text-xs border border-black flex items-center justify-center shrink-0">
                      {glyph('battle_lantern')}
                    </span>
                    <div>
                      <div className="font-serif text-[13px] font-extrabold uppercase tracking-wider text-[#e2d9c6] leading-tight">
                        Lanterne d&apos;Ys
                      </div>
                      <div className="text-[10.5px] font-sans text-[#c4bcab]/70 leading-tight tabular-nums">
                        -1 Élan · {lanternChargesLeft}/{LANTERN_HEAL_MAX_CHARGES} charges
                      </div>
                    </div>
                  </div>
                  <Flame className="w-4 h-4 text-[#c89b4b] shrink-0" />
                </div>
              </button>

              {/* [5 / Y] Provisions */}
              <button
                type="button"
                onMouseEnter={() => setMenuFocusIdx(4)}
                onClick={() => {
                  soundEngine.playUiClick();
                  setSkillsOpen(false);
                  setSubFocusIdx(0);
                  setConsumablesOpen(true);
                }}
                className={`bd-button group -skew-x-6 mr-5 w-[290px] sm:w-[320px] px-3.5 py-2 bg-gradient-to-r from-[#10110f]/95 to-[#1f1910]/95 hover:from-[#1d1c16] hover:to-[#2e2416] border-[#a88242]/65 text-left ${
                  isGamepad && menuFocusIdx === 4 ? 'ring-1 ring-[#f0d388]' : ''
                }`}
              >
                <div className="skew-x-6 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="min-w-[24px] h-6 px-1 bg-[#b08742] text-[#090c0e] font-sans font-extrabold text-xs border border-black flex items-center justify-center shrink-0">
                      {glyph('battle_consumables')}
                    </span>
                    <div>
                      <div className="font-serif text-[13px] font-extrabold uppercase tracking-wider text-[#e2d9c6] group-hover:text-[#f0d388] leading-tight">
                        Provisions
                      </div>
                      <div className="text-[10.5px] font-sans text-[#dfc083]/85 leading-tight tabular-nums">
                        0 Élan · {totalConsumables} objet{totalConsumables > 1 ? 's' : ''} en besace
                      </div>
                    </div>
                  </div>
                  <FlaskConical className="w-4 h-4 text-[#e6c47c] shrink-0" />
                </div>
              </button>
            </div>
          )}

          {/* EXPANDED RUNIC SKILLS SUB-MENU (3 Skills + Rank 5 Mastery Header) */}
          {battle.phase === 'PLAYER_MENU' && skillsOpen && (
            <div className="flex flex-col items-end gap-1.5 w-full max-w-[375px]">
              <div className="flex flex-wrap items-center justify-between gap-1.5 w-full">
                <div className="flex items-center gap-1.5">
                  <span className="bg-[#0b0e10]/95 border border-[#3d4d50] px-2 py-1 shadow-[2px_3px_8px_rgba(4,6,8,0.92)] text-[9.5px] font-sans uppercase tracking-[0.16em] text-[#5ccbc2] font-bold whitespace-nowrap">
                    Compétences · {cls.name}
                  </span>
                  {rank >= 5 && (
                    <span
                      title={mastery.description}
                      className="inline-flex items-center gap-1 px-1.5 py-1 bg-[#241b0c]/95 border border-[#c89b4b] text-[9px] font-sans font-bold uppercase text-[#f2d68d] whitespace-nowrap"
                    >
                      <Award className="w-3 h-3 text-[#e6c47c] shrink-0" />
                      {mastery.name}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    setSkillsOpen(false);
                  }}
                  className="bd-button px-2 py-0.5 bg-[#0e1215] hover:bg-[#1a2125] text-[#d5ccb8]/85 text-[10px] font-sans uppercase flex items-center gap-1 shrink-0"
                >
                  <ChevronLeft className="w-3 h-3" />
                  <span>Retour [{glyph('cancel')}]</span>
                </button>
              </div>

              {cls.battleSkills.map((skill, idx) => {
                const requiredRank = skill.unlockRank ?? 1;
                const unlocked = rank >= requiredRank;
                const affordable = battle.ap >= skill.apCost;
                const canCast = unlocked && affordable;
                const hotkeyLabel =
                  idx === 0
                    ? glyph('skill_1')
                    : idx === 1
                    ? glyph('skill_2')
                    : glyph('skill_3');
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
                    disabled={!canCast}
                    onMouseEnter={() => setSubFocusIdx(idx)}
                    onClick={() => {
                      if (!canCast) return;
                      soundEngine.playUiClick();
                      setSkillsOpen(false);
                      battleController.chooseSkill(skill.id);
                    }}
                    className={`bd-button -skew-x-3 w-full px-3.5 py-2 text-left transition-all ${
                      canCast
                        ? 'bg-gradient-to-r from-[#0b1013]/95 to-[#102226]/95 hover:from-[#12272c] hover:to-[#18353b] border-[#5ccbc2]/70'
                        : 'bg-[#090c0e]/80 border-[#1e2326] opacity-50 cursor-not-allowed'
                    } ${isGamepad && subFocusIdx === idx ? 'ring-1 ring-[#7de0d8]' : ''}`}
                  >
                    <div className="skew-x-3 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {unlocked ? (
                            <span className="px-1.5 py-[1px] bg-[#5ccbc2] text-[#090c0e] font-sans font-extrabold text-[9.5px] border border-black shrink-0">
                              {hotkeyLabel}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-[1px] bg-[#261c12] text-[#e6c47c] font-sans font-bold text-[9.5px] border border-[#c89b4b]/60 shrink-0">
                              <Lock className="w-2.5 h-2.5" />
                              Rang {requiredRank}
                            </span>
                          )}
                          <span className="font-serif text-[13px] font-extrabold text-[#e4dbc8] truncate">
                            {skill.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="px-1 py-[1px] bg-[#07090b] border border-[#3d4548] text-[9px] font-sans uppercase text-[#cfc6b4]/75">
                            {targetTag}
                          </span>
                          <span
                            className={`px-1.5 py-[1px] border border-black font-sans font-extrabold text-[10px] ${
                              canCast
                                ? 'bg-[#c89b4b] text-[#090c0e]'
                                : !unlocked
                                ? 'bg-[#2a2c30] text-parchment/60'
                                : 'bg-[#401212] text-red-200'
                            }`}
                          >
                            {skill.apCost} Élan
                          </span>
                        </div>
                      </div>
                      <p className="text-[10.5px] font-body text-[#d5ccb8]/80 leading-tight">
                        {skill.description}
                      </p>
                      {skill.qteBeats > 0 && (
                        <div className="text-[9.5px] font-sans text-[#c89b4b]/85 leading-tight">
                          QTE : {skill.qteBeats}{' '}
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

          {/* EXPANDED PROVISIONS / CONSUMABLES SUB-MENU */}
          {battle.phase === 'PLAYER_MENU' && consumablesOpen && (
            <div className="flex flex-col items-end gap-1.5 w-full max-w-[375px]">
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="bg-[#12100b]/95 border border-[#c89b4b]/55 px-2.5 py-1 shadow-[2px_3px_8px_rgba(4,6,8,0.92)] text-[10px] font-sans uppercase tracking-[0.18em] text-[#e6c47c] font-bold">
                  Provisions · 0 Élan
                </span>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    setConsumablesOpen(false);
                  }}
                  className="bd-button px-2 py-0.5 bg-[#0e1215] hover:bg-[#1a2125] text-[#d5ccb8]/85 text-[10px] font-sans uppercase flex items-center gap-1"
                >
                  <ChevronLeft className="w-3 h-3" />
                  <span>Retour [{glyph('cancel')}]</span>
                </button>
              </div>

              {(['cidre_ker_ys', 'baume_tourbe', 'huile_lanterne', 'sel_iroise'] as const).map(
                (cid, idx) => {
                  const def = CONSUMABLES_CATALOG[cid];
                  const stock = consumables[cid] ?? 0;
                  const cidreFull = cid === 'cidre_ker_ys' && hp >= maxHp;
                  const usable = stock > 0 && !cidreFull;
                  const itemGlyph = isGamepad
                    ? idx === 0
                      ? 'X'
                      : idx === 1
                      ? 'Y'
                      : idx === 2
                      ? 'RB'
                      : 'A'
                    : String(idx + 1);

                  return (
                    <button
                      key={cid}
                      type="button"
                      disabled={!usable}
                      onMouseEnter={() => setSubFocusIdx(idx)}
                      onClick={() => {
                        if (!usable) return;
                        soundEngine.playUiClick();
                        setConsumablesOpen(false);
                        battleController.chooseConsumable(cid);
                      }}
                      className={`bd-button -skew-x-3 w-full px-3 py-1.5 text-left transition-all ${
                        usable
                          ? 'bg-gradient-to-r from-[#101210]/95 to-[#1f1910]/95 hover:from-[#1d1c16] hover:to-[#2e2416] border-[#c89b4b]/60'
                          : 'bg-[#090c0e]/80 border-[#1e2326] opacity-45 cursor-not-allowed'
                      } ${isGamepad && subFocusIdx === idx ? 'ring-1 ring-[#f0d388]' : ''}`}
                    >
                      <div className="skew-x-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="min-w-[20px] h-5 px-1 bg-[#c89b4b] text-[#090c0e] font-sans font-extrabold text-[10px] border border-black flex items-center justify-center shrink-0">
                            {itemGlyph}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="w-2 h-2 rounded-full shrink-0 border border-black"
                                style={{ backgroundColor: def.accentColor }}
                              />
                              <span className="font-serif text-[12.5px] font-bold text-[#ece3d0] truncate">
                                {def.name}
                              </span>
                            </div>
                            <p className="text-[10px] font-body text-[#d5ccb8]/80 leading-tight">
                              {def.description}
                              {cidreFull ? ' (PV pleins)' : ''}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-sans font-bold tabular-nums border shrink-0 ${
                            stock > 0
                              ? 'bg-[#17130d] border-[#c89b4b]/60 text-[#f0d388]'
                              : 'bg-[#0c1013] border-[#2e3539] text-parchment/45'
                          }`}
                        >
                          {stock}/{CONSUMABLE_MAX_CARRY}
                        </span>
                      </div>
                    </button>
                  );
                }
              )}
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
                        ? `ATTAQUE ÉCARLATE — ESQUIVEZ [${glyph('dodge')}] !`
                        : `Préparez votre Esquive [${glyph('dodge')}] ou Parade [${glyph('parry')}] !`
                      : battle.phase === 'PLAYER_QTE'
                      ? `Pressez [${glyph('qte')}] au cœur du losange !`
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
