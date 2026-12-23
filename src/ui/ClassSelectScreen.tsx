import React, { useEffect } from 'react';
import {
  Anchor,
  ArrowLeft,
  Award,
  Compass,
  Eye,
  Feather,
  Lock,
  Settings,
  Shield,
  Sparkles,
  Sword,
  Wind,
} from 'lucide-react';
import { CHARACTER_CLASSES, CLASS_LIST, ClassId } from '../config/classes';
import { DIFFICULTY_LIST, DifficultyId } from '../config/difficulty';
import { CLASS_MASTERIES } from '../config/progression';
import { soundEngine } from '../engine/audio/soundEngine';
import {
  subscribeGamepadButtons,
  useInputPrompts,
} from '../engine/input/inputManager';
import { useGameStore } from '../state/gameStore';

const CLASS_VISUAL_IDENTITY: Record<
  ClassId,
  { badge: string; silhouette: string }
> = {
  'garde-menhir': {
    badge: 'Fourrure de Loup & Marteau',
    silhouette:
      'Guerrier sans capuche à tresse guerrière, manteau de fourrure de loup sur épaulières rivetées, tassettes cloutées & marteau runique à deux mains.',
  },
  'passeur-ecume': {
    badge: 'Ciré Marin, Sabre & Astrolabe',
    silhouette:
      'Corsaire breton en bonnet de mer et écharpe de laine, long ciré ardoise à col relevé, astrolabe de cuivre à la ceinture & sabre d’abordage au fourreau.',
  },
  'barde-tisseur': {
    badge: 'Diadème, Harpe & Bâton',
    silhouette:
      'Scalde sans capuche au diadème celtique doré, robe sombre et étole brodée de nœuds d’or, harpe bretonne sculptée au dos & bâton de frêne runique.',
  },
  'ombrier-yeun': {
    badge: 'Bois de Cerf & Serpe',
    silhouette:
      'Druide du seuil encapuchonné et couronné de bois de cerf, ronces enroulées au bras, lanterne spectrale vert-émeraude & serpe rituelle en fer battu.',
  },
};

function ClassIcon({ id }: { id: ClassId }) {
  switch (id) {
    case 'garde-menhir':
      return <Shield className="w-4 h-4 text-[#5ccbc2]" />;
    case 'passeur-ecume':
      return <Anchor className="w-4 h-4 text-[#8eb2bd]" />;
    case 'barde-tisseur':
      return <Feather className="w-4 h-4 text-[#c89b4b]" />;
    case 'ombrier-yeun':
      return <Sparkles className="w-4 h-4 text-[#6ba892]" />;
  }
}

interface StatBarProps {
  label: string;
  value: number;
  max: number;
  colorClass: string;
}

function StatBar({ label, value, max, colorClass }: StatBarProps) {
  const pct = Math.min(100, Math.max(8, Math.round((value / max) * 100)));
  return (
    <div className="space-y-0.5">
      <div className="flex justify-between text-[10px] font-sans uppercase tracking-wider text-parchment/75">
        <span>{label}</span>
        <span className="text-parchment/90 font-semibold tabular-nums">{pct}%</span>
      </div>
      <div className="h-1.5 w-full bg-[#07090b]/90 border border-black/80 overflow-hidden">
        <div className={`h-full ${colorClass}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export const ClassSelectScreen: React.FC = () => {
  const selectedId = useGameStore((s) => s.classId);
  const difficulty = useGameStore((s) => s.difficulty);
  const setDifficulty = useGameStore((s) => s.setDifficulty);
  const startNewExpedition = useGameStore((s) => s.startNewExpedition);
  const returnToTitle = useGameStore((s) => s.returnToTitle);
  const toggleSettings = useGameStore((s) => s.toggleSettings);

  const { glyph } = useInputPrompts();

  const activeClass = CHARACTER_CLASSES[selectedId];
  const activeIdentity = CLASS_VISUAL_IDENTITY[selectedId];
  const startingSkills = activeClass.battleSkills.slice(0, 2);
  const rank3Skill = activeClass.battleSkills[2];
  const classMastery = CLASS_MASTERIES[selectedId];

  const handlePreviewClass = (id: ClassId) => {
    soundEngine.init();
    soundEngine.playUiClick();
    // Live-swap the 3D sculpted hero on the stormy Crozon bluff instantaneously
    const cls = CHARACTER_CLASSES[id];
    useGameStore.setState({
      classId: id,
      hp: cls.stats.maxHp,
      maxHp: cls.stats.maxHp,
      stamina: cls.stats.maxStamina,
      maxStamina: cls.stats.maxStamina,
    });
  };

  const handleEmbark = () => {
    soundEngine.init();
    soundEngine.playUiClick();
    startNewExpedition(selectedId);
  };

  const handleReturnTitle = () => {
    soundEngine.init();
    soundEngine.playUiClick();
    returnToTitle();
  };

  // Gamepad navigation inside ClassSelectScreen (D-pad cycle classes, A embark, B back to title)
  useEffect(() => {
    return subscribeGamepadButtons((button) => {
      const state = useGameStore.getState();
      if (state.screenPhase !== 'class_select' || state.settingsOpen) return;

      const idx = CLASS_LIST.findIndex((c) => c.id === state.classId);
      if (button === 'DPAD_RIGHT' || button === 'DPAD_DOWN') {
        const next = CLASS_LIST[(idx + 1) % CLASS_LIST.length];
        handlePreviewClass(next.id);
      } else if (button === 'DPAD_LEFT' || button === 'DPAD_UP') {
        const prev = CLASS_LIST[(idx - 1 + CLASS_LIST.length) % CLASS_LIST.length];
        handlePreviewClass(prev.id);
      } else if (button === 'A') {
        soundEngine.init();
        soundEngine.playUiClick();
        state.startNewExpedition(state.classId);
      } else if (button === 'B') {
        soundEngine.init();
        soundEngine.playUiClick();
        state.returnToTitle();
      }
    });
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col md:flex-row justify-between overflow-hidden">
      {/* Atmospheric left-side dark-iron gradient fade ONLY — center & right remain 100% open to the live 3D sculpted hero! */}
      <div
        className="pointer-events-none fixed inset-y-0 left-0 w-full md:w-[56%] max-w-[660px] -z-10"
        style={{
          background:
            'linear-gradient(90deg, rgba(7, 10, 12, 0.94) 0%, rgba(9, 13, 16, 0.84) 68%, rgba(9, 13, 16, 0.35) 88%, rgba(9, 13, 16, 0) 100%)',
        }}
      />

      {/* LEFT SIDEBAR: Navigation + 4 Compact Class Cards + Lore/Skills + Difficulty Strip + Embark CTA */}
      <aside className="pointer-events-auto w-full md:w-[475px] lg:w-[515px] h-full flex flex-col justify-between px-3.5 sm:px-4 py-2 overflow-y-auto gap-1.5">
        {/* Top Navigation & Title Header */}
        <header className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleReturnTitle}
              className="bd-button px-2.5 py-1 bg-[#0c1013]/90 hover:bg-[#171f24] border-[#3a4348] text-[#e2d9c6] text-[10px] font-sans font-semibold uppercase tracking-wider inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3 h-3 text-[#c89b4b]" />
              <span>Retour au titre</span>
              <span className="text-[9px] text-parchment/55">[{glyph('cancel')}]</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.init();
                soundEngine.playUiClick();
                toggleSettings(true);
              }}
              className="bd-button px-2 py-1 bg-[#0c1013]/90 hover:bg-[#171f24] border-[#3a4348] text-[#9ce3dc] text-[10px] font-sans uppercase tracking-wider inline-flex items-center gap-1"
              title="Ouvrir les Options"
            >
              <Settings className="w-3 h-3 text-[#5ccbc2]" />
              <span>Options</span>
            </button>
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <h1 className="font-serif text-lg sm:text-[21px] font-extrabold tracking-[0.05em] text-[#e6dcc8] leading-tight whitespace-nowrap drop-shadow-[0_3px_0_rgba(5,7,9,0.95)]">
              NOUVELLE EXPÉDITION{' '}
              <span className="text-[#c89b4b] font-bold">· LIGNÉE</span>
            </h1>
            <span className="hidden sm:inline-flex items-center gap-1 text-[9.5px] font-sans uppercase tracking-[0.16em] text-[#c89b4b]/85 shrink-0">
              <Compass className="w-3 h-3" />
              Crozon
            </span>
          </div>
        </header>

        {/* 2x2 Compact Dark-Iron Class Selector Grid */}
        <div className="grid grid-cols-2 gap-1.5">
          {CLASS_LIST.map((cls) => {
            const isSelected = cls.id === selectedId;
            const identity = CLASS_VISUAL_IDENTITY[cls.id];
            return (
              <button
                key={cls.id}
                type="button"
                onClick={() => handlePreviewClass(cls.id)}
                className={`group text-left px-2 py-1.5 border transition-all duration-150 ${
                  isSelected
                    ? 'bg-[#12171b]/95 border-[#c89b4b] ring-1 ring-[#c89b4b]/70 shadow-[0_0_16px_rgba(200,155,75,0.22),2px_3px_8px_rgba(0,0,0,0.9)]'
                    : 'bg-[#0b0e10]/85 border-[#2d3539] hover:border-[#6a7377] hover:bg-[#101519]/90'
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <div
                      className="w-5 h-5 border border-[#4a5256] flex items-center justify-center shrink-0"
                      style={{ backgroundColor: cls.colors.cloak }}
                    >
                      <ClassIcon id={cls.id} />
                    </div>
                    <span className="text-[9.5px] font-sans uppercase tracking-wider text-parchment/70 truncate">
                      {cls.subtitle}
                    </span>
                  </div>
                  {isSelected && (
                    <span className="w-1.5 h-1.5 rotate-45 bg-[#c89b4b] shrink-0 shadow-[0_0_6px_#c89b4b]" />
                  )}
                </div>

                <div className="font-serif text-[13px] font-bold text-[#ebe2cf] leading-tight truncate">
                  {cls.name}
                </div>
                <div className="text-[10px] italic text-[#c89b4b]/85 truncate">
                  {identity.badge}
                </div>
                <div className="mt-1 pt-0.5 border-t border-parchment/10 flex items-center gap-1 text-[9.5px] text-parchment/75 truncate">
                  <Sword className="w-2.5 h-2.5 text-[#c89b4b] shrink-0" />
                  <span className="truncate">{cls.weaponLabel}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Active Class Details, 2 Starting Runic Skills, Rank 3/5 Unlocks & Compact Stats */}
        <section className="bd-panel-parchment px-2.5 py-1.5 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif text-sm font-bold text-[#c89b4b] leading-tight">
              {activeClass.name}
            </h2>
            <span className="text-[9.5px] font-sans uppercase tracking-wider px-1.5 py-0.5 bg-[#090c0e]/90 border border-[#5ccbc2]/35 text-[#5ccbc2]">
              Sort [{glyph('spell')}] : {activeClass.magicName}
            </span>
          </div>

          <p className="text-[10.5px] text-[#e2d9c6]/90 leading-tight flex items-start gap-1.5">
            <Eye className="w-3 h-3 text-[#c89b4b] shrink-0 mt-0.5" />
            <span>{activeIdentity.silhouette}</span>
          </p>

          {/* 2 Starting Signature Battle Runic Skills */}
          <div className="space-y-1">
            {startingSkills.map((skill) => {
              const targetTag =
                skill.target === 'all'
                  ? 'Zone'
                  : skill.target === 'self'
                  ? 'Soi'
                  : 'Cible';
              return (
                <div
                  key={skill.id}
                  className="px-2 py-1 bg-[#0a0e11]/90 border border-[#3a4a4e]/75 space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-serif text-[11.5px] font-bold text-[#e6dcc8] flex items-center gap-1 truncate">
                      <Sparkles className="w-2.5 h-2.5 text-[#5ccbc2] shrink-0" />
                      <span className="truncate">{skill.name}</span>
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="px-1 py-[0.5px] bg-[#07090b] border border-parchment/15 text-[8.5px] font-sans uppercase text-parchment/70">
                        {targetTag}
                      </span>
                      <span className="px-1 py-[0.5px] bg-[#c89b4b] text-[#090c0e] font-sans font-extrabold text-[9px]">
                        {skill.apCost} Élan
                      </span>
                    </div>
                  </div>
                  <p className="text-[9.5px] font-body text-parchment/75 leading-tight">
                    {skill.description}
                  </p>
                </div>
              );
            })}

            {/* Compact Rank 3 Skill & Rank 5 Mastery Strip */}
            <div className="grid grid-cols-2 gap-1">
              {rank3Skill && (
                <div
                  className="px-2 py-1 bg-[#0b1113]/90 border border-[#34464a] flex items-center gap-1.5 min-w-0"
                  title={rank3Skill.description}
                >
                  <Lock className="w-2.5 h-2.5 text-[#5ccbc2] shrink-0" />
                  <span className="text-[9.5px] font-sans text-[#9ce3dc] truncate">
                    <strong>R3 :</strong> {rank3Skill.name}
                  </span>
                </div>
              )}
              <div
                className="px-2 py-1 bg-[#16120b]/90 border border-[#c89b4b]/40 flex items-center gap-1.5 min-w-0"
                title={classMastery.description}
              >
                <Award className="w-2.5 h-2.5 text-[#c89b4b] shrink-0" />
                <span className="text-[9.5px] font-sans text-[#e6c47c] truncate">
                  <strong>R5 :</strong> {classMastery.name}
                </span>
              </div>
            </div>
          </div>

          {/* 2x2 Compact Stat Bars */}
          <div className="grid grid-cols-2 gap-x-2.5 gap-y-0.5 pt-1 border-t border-parchment/10">
            <StatBar
              label="Vitalité"
              value={activeClass.stats.maxHp}
              max={150}
              colorClass="bg-[#8c2424]"
            />
            <StatBar
              label="Mer & Houle"
              value={activeClass.stats.rowingTolerance * 100}
              max={160}
              colorClass="bg-[#4b7885]"
            />
            <StatBar
              label="Sang-Froid"
              value={(1.5 - activeClass.stats.sangFroidInstability) * 100}
              max={110}
              colorClass="bg-[#c89b4b]"
            />
            <StatBar
              label="Runes"
              value={activeClass.stats.ritualToleranceRad * 100}
              max={42}
              colorClass="bg-[#5ccbc2]"
            />
          </div>

          <p className="text-[10px] italic text-parchment/65 flex items-start gap-1.5 leading-tight">
            <Wind className="w-3 h-3 text-[#c89b4b] shrink-0 mt-0.5" />
            <span>
              <strong className="text-parchment/85 not-italic">Yann :</strong>{' '}
              {activeClass.yannClassBiasNote}
            </span>
          </p>
        </section>

        {/* Compact Difficulty Selector + Primary Embark CTA */}
        <div className="space-y-1.5">
          <div className="bg-[#0a0e11]/90 border border-[#323b40] px-2.5 py-1.5 space-y-1">
            <div className="flex items-center justify-between text-[9.5px] font-sans uppercase tracking-wider">
              <span className="text-[#c89b4b] font-bold flex items-center gap-1">
                <Shield className="w-3 h-3" />
                Difficulté
              </span>
              <span className="text-parchment/65 normal-case tracking-normal truncate max-w-[290px]">
                {DIFFICULTY_LIST.find((d) => d.id === difficulty)?.subtitle}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {DIFFICULTY_LIST.map((diff) => {
                const active = diff.id === difficulty;
                const activeTone =
                  diff.id === 'annwn'
                    ? 'bg-[#6b1a1f] border-[#e06666] text-[#fde2e2]'
                    : diff.id === 'recit'
                    ? 'bg-[#133338] border-[#5ccbc2] text-[#b4f2ec]'
                    : 'bg-[#c89b4b] border-[#f0d388] text-[#090c0e]';
                return (
                  <button
                    key={diff.id}
                    type="button"
                    title={diff.description}
                    onClick={() => {
                      soundEngine.init();
                      soundEngine.playUiClick();
                      setDifficulty(diff.id as DifficultyId);
                    }}
                    className={`bd-button py-1 px-2 text-[10.5px] font-sans font-bold uppercase tracking-wider transition-all ${
                      active
                        ? activeTone
                        : 'bg-[#0d1114] hover:bg-[#171e22] border-[#2e363a] text-[#d6ccb8]/75'
                    }`}
                  >
                    {diff.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={handleEmbark}
            className="bd-button w-full py-2 px-4 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-xs sm:text-sm tracking-wider uppercase flex items-center justify-center gap-2"
          >
            <Anchor className="w-4 h-4" />
            <span>Embarquer vers Ker-Ys</span>
          </button>

          <div className="text-center text-[9.5px] font-sans text-parchment/55 tracking-wide leading-tight">
            {glyph('move')} Déplacement • {glyph('interact')} Interagir • {glyph('cidre')} Cidre •{' '}
            {glyph('parry')} Parade • {glyph('dodge')} Esquive
          </div>
        </div>
      </aside>

      {/* RIGHT-SIDE LIVE 3D SHOWCASE LABEL */}
      <div className="pointer-events-none hidden md:flex flex-col justify-end items-end flex-1 p-6">
        <div className="bg-[#090c0e]/80 backdrop-blur-[2px] border-r-2 border-[#c89b4b] px-4 py-2 text-right shadow-[0_6px_20px_rgba(0,0,0,0.8)]">
          <div className="text-[10px] font-sans uppercase tracking-[0.22em] text-[#c89b4b]">
            Aperçu 3D en Direct · {activeClass.subtitle}
          </div>
          <div className="font-serif text-lg font-bold text-[#ece3d0] leading-tight">
            {activeClass.name}
          </div>
          <div className="text-xs italic text-[#cfc6b4]/80">{activeClass.epithet}</div>
        </div>
      </div>
    </div>
  );
};
