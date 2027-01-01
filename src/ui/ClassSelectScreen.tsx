import React, { useEffect } from 'react';
import {
  Anchor,
  ArrowLeft,
  Compass,
  Feather,
  Lock,
  Settings,
  Shield,
  Sparkles,
  Sword,
} from 'lucide-react';
import {
  CHARACTER_CLASSES,
  CLASS_LIST,
  ClassId,
  VERTICAL_SLICE_CLASS_IDS,
} from '../config/classes';
import { DIFFICULTY_LIST, DifficultyId } from '../config/difficulty';
import { soundEngine } from '../engine/audio/soundEngine';
import {
  subscribeGamepadButtons,
  useInputPrompts,
} from '../engine/input/inputManager';
import { useGameStore } from '../state/gameStore';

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

export const ClassSelectScreen: React.FC = () => {
  const selectedId = useGameStore((s) => s.classId);
  const difficulty = useGameStore((s) => s.difficulty);
  const setDifficulty = useGameStore((s) => s.setDifficulty);
  const startNewExpedition = useGameStore((s) => s.startNewExpedition);
  const returnToTitle = useGameStore((s) => s.returnToTitle);
  const toggleSettings = useGameStore((s) => s.toggleSettings);

  const { glyph } = useInputPrompts();

  const playableIds = VERTICAL_SLICE_CLASS_IDS;
  const effectiveSelectedId: ClassId = playableIds.includes(selectedId)
    ? selectedId
    : playableIds[0];
  const activeClass = CHARACTER_CLASSES[effectiveSelectedId];

  const baseUrl = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');
  const getPortraitUrl = (id: ClassId) =>
    playableIds.includes(id)
      ? `${baseUrl}characters/${id}/token.webp`
      : CHARACTER_CLASSES[id].artImage;

  const handleSelect = (id: ClassId) => {
    if (!playableIds.includes(id)) return;
    soundEngine.init();
    soundEngine.playUiClick();
    const cls = CHARACTER_CLASSES[id];
    useGameStore.setState({
      classId: id,
      hp: cls.stats.maxHp,
      maxHp: cls.stats.maxHp,
      stamina: cls.stats.maxStamina,
      maxStamina: cls.stats.maxStamina,
    });
  };

  useEffect(() => {
    return subscribeGamepadButtons((button) => {
      const state = useGameStore.getState();
      if (state.screenPhase !== 'class_select' || state.settingsOpen) return;
      const curIdx = playableIds.indexOf(effectiveSelectedId);
      if (button === 'DPAD_RIGHT' || button === 'DPAD_DOWN') {
        handleSelect(playableIds[(curIdx + 1) % playableIds.length]);
      } else if (button === 'DPAD_LEFT' || button === 'DPAD_UP') {
        handleSelect(playableIds[(curIdx - 1 + playableIds.length) % playableIds.length]);
      } else if (button === 'A') {
        soundEngine.init();
        soundEngine.playUiClick();
        state.startNewExpedition(effectiveSelectedId);
      } else if (button === 'B') {
        soundEngine.init();
        soundEngine.playUiClick();
        state.returnToTitle();
      }
    });
  }, [effectiveSelectedId, playableIds]);

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col md:flex-row justify-between overflow-hidden">
      <div
        className="pointer-events-none fixed inset-y-0 left-0 w-full md:w-[58%] max-w-[680px] -z-10"
        style={{
          background:
            'linear-gradient(90deg, rgba(7, 10, 12, 0.94) 0%, rgba(9, 13, 16, 0.85) 68%, rgba(9, 13, 16, 0.35) 88%, rgba(9, 13, 16, 0) 100%)',
        }}
      />

      {/* Left Sidebar */}
      <aside className="pointer-events-auto w-full md:w-[510px] h-full flex flex-col justify-between px-4 py-3 overflow-y-auto gap-2">
        <header className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                returnToTitle();
              }}
              className="bd-button px-2.5 py-1 bg-[#0c1013]/90 border-[#3a4348] text-[#e2d9c6] text-[10px] font-sans uppercase inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3 h-3 text-[#c89b4b]" />
              <span>Titre [{glyph('cancel')}]</span>
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                toggleSettings(true);
              }}
              className="bd-button px-2.5 py-1 bg-[#0c1013]/90 border-[#3a4348] text-[#9ce3dc] text-[10px] font-sans uppercase inline-flex items-center gap-1"
            >
              <Settings className="w-3 h-3 text-[#5ccbc2]" />
              <span>Options</span>
            </button>
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <h1 className="font-serif text-xl font-extrabold tracking-[0.05em] text-[#e6dcc8]">
              LIGNÉE DU VEILLEUR
            </h1>
            <span className="inline-flex items-center gap-1 text-[9.5px] font-sans uppercase tracking-[0.16em] text-[#c89b4b]">
              <Compass className="w-3 h-3" />
              V2 HD-2D
            </span>
          </div>
        </header>

        {/* 2x2 Grid: 2 Playable Vertical Slice + 2 Extension post-slice */}
        <div className="grid grid-cols-2 gap-2">
          {CLASS_LIST.map((cls) => {
            const isPlayable = playableIds.includes(cls.id);
            const isSelected = isPlayable && cls.id === effectiveSelectedId;
            return (
              <button
                key={cls.id}
                type="button"
                disabled={!isPlayable}
                onClick={() => handleSelect(cls.id)}
                className={`text-left p-2 border transition-all relative ${
                  !isPlayable
                    ? 'bg-[#090c0e]/70 border-[#262d32] opacity-60 cursor-not-allowed'
                    : isSelected
                      ? 'bg-[#12181c]/95 border-[#c89b4b] ring-1 ring-[#c89b4b]/70 shadow-[0_0_16px_rgba(200,155,75,0.22)]'
                      : 'bg-[#0b0e10]/85 border-[#2d3539] hover:border-[#6a7377]'
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <div
                    className="w-10 h-10 border border-[#4a5256] overflow-hidden shrink-0"
                    style={{
                      background:
                        'radial-gradient(ellipse at 50% 42%, rgba(92, 130, 142, 0.35) 0%, rgba(26, 38, 44, 0.55) 55%, rgba(9, 12, 14, 0.92) 100%)',
                    }}
                  >
                    <img
                      src={getPortraitUrl(cls.id)}
                      alt={cls.name}
                      className={`w-full h-full object-contain ${!isPlayable ? 'grayscale' : ''}`}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <ClassIcon id={cls.id} />
                      <span className="text-[9.5px] font-sans uppercase text-parchment/70 truncate">
                        {cls.subtitle}
                      </span>
                    </div>
                    <div className="font-serif text-[12.5px] font-bold text-[#ebe2cf] leading-tight truncate">
                      {cls.name}
                    </div>
                  </div>
                </div>

                {!isPlayable ? (
                  <div className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#121619] border border-[#3a4348] text-[9px] font-sans font-bold uppercase text-parchment/65">
                    <Lock className="w-2.5 h-2.5" />
                    <span>Extension post-slice</span>
                  </div>
                ) : (
                  <div className="text-[9.5px] font-sans text-[#9ce3dc] flex items-center gap-1 truncate">
                    <Sword className="w-2.5 h-2.5 text-[#c89b4b] shrink-0" />
                    <span className="truncate">{cls.weaponLabel}</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Active Playable Class Details */}
        <section className="bd-panel-parchment p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif text-base font-bold text-[#c89b4b]">
              {activeClass.name}
            </h2>
            <span className="text-[10px] font-sans uppercase px-2 py-0.5 bg-[#090c0e] border border-[#5ccbc2]/45 text-[#5ccbc2]">
              {activeClass.stats.maxHp} PV · {activeClass.magicName}
            </span>
          </div>
          <p className="text-xs font-body text-[#e2d9c6]/90 leading-snug">
            {activeClass.lore}
          </p>
          <div className="space-y-1">
            {activeClass.battleSkills.slice(0, 2).map((sk) => (
              <div
                key={sk.id}
                className="px-2 py-1 bg-[#0a0e11] border border-[#3a4a4e]/75 flex items-center justify-between gap-2 text-[11px]"
              >
                <span className="font-serif font-bold text-[#ece3d0] truncate">{sk.name}</span>
                <span className="px-1.5 py-[1px] bg-[#c89b4b] text-[#090c0e] font-sans font-extrabold text-[9px]">
                  {sk.apCost} PA
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Difficulty + Embark */}
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-1.5">
            {DIFFICULTY_LIST.map((diff) => {
              const active = diff.id === difficulty;
              return (
                <button
                  key={diff.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    setDifficulty(diff.id as DifficultyId);
                  }}
                  className={`bd-button py-1.5 text-[10.5px] font-sans font-bold uppercase ${
                    active
                      ? 'bg-[#c89b4b] text-[#090c0e]'
                      : 'bg-[#0d1114] text-[#d6ccb8]/75 border-[#2e363a]'
                  }`}
                >
                  {diff.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              soundEngine.init();
              soundEngine.playUiClick();
              startNewExpedition(effectiveSelectedId);
            }}
            className="bd-button w-full py-2.5 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-sm uppercase tracking-wider flex items-center justify-center gap-2"
          >
            <Anchor className="w-4 h-4" />
            <span>Embarquer vers le Havre de Ker-Ys</span>
          </button>
        </div>
      </aside>

      {/* Right BD Portrait Showcase */}
      <div className="pointer-events-none hidden md:flex flex-col justify-center items-center flex-1 p-8">
        <div
          className="relative p-5 border-2 border-[#c89b4b]/70 shadow-[0_14px_44px_rgba(0,0,0,0.88)] flex flex-col items-center gap-3 overflow-hidden"
          style={{
            background:
              'radial-gradient(ellipse at 50% 40%, rgba(92, 134, 146, 0.34) 0%, rgba(28, 42, 48, 0.56) 52%, rgba(9, 12, 14, 0.90) 100%)',
          }}
        >
          <div
            className="relative w-52 h-52 flex items-center justify-center rounded-sm"
            style={{
              background:
                'radial-gradient(circle at 50% 46%, rgba(110, 162, 174, 0.24) 0%, rgba(24, 36, 42, 0.14) 60%, rgba(9, 12, 14, 0) 100%)',
            }}
          >
            <img
              src={getPortraitUrl(effectiveSelectedId)}
              alt={activeClass.name}
              className="w-52 h-52 object-contain drop-shadow-[0_10px_22px_rgba(0,0,0,0.92)]"
            />
          </div>
          <div className="text-center">
            <div className="text-[10px] font-sans uppercase tracking-[0.22em] text-[#c89b4b]">
              {activeClass.subtitle}
            </div>
            <div className="font-serif text-xl font-bold text-[#ece3d0]">
              {activeClass.name}
            </div>
            <div className="text-xs italic text-[#cfc6b4]/80">{activeClass.epithet}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
