import React, { useEffect } from 'react';
import {
  Anchor,
  ArrowLeft,
  Compass,
  Feather,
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
            <h1 className="font-serif text-xl font-extrabold tracking-[0.05em] text-[#ece2ce]">
              LIGNÉE DU VEILLEUR
            </h1>
            <span className="inline-flex items-center gap-1 text-[10px] font-sans uppercase tracking-[0.18em] text-[#c89b4b]">
              <Compass className="w-3 h-3" />
              Finistère · XIVe
            </span>
          </div>
        </header>

        {/* 2x2 Grid: 4 Playable Classes with Expressive Inked Portraits */}
        <div className="grid grid-cols-2 gap-2.5">
          {CLASS_LIST.map((cls) => {
            const isSelected = cls.id === effectiveSelectedId;
            return (
              <button
                key={cls.id}
                type="button"
                onClick={() => handleSelect(cls.id)}
                className={`bd-button text-left p-2 transition-all relative flex flex-col gap-1.5 ${
                  isSelected
                    ? 'bg-[#1a1610]/95 border-[#e6c47c] ring-1 ring-[#c89b4b]/80 shadow-[0_0_18px_rgba(200,155,75,0.24)]'
                    : 'bg-[#0d1114]/90 border-[#2e363a] hover:border-[#786549]'
                }`}
              >
                <div
                  className={`relative w-full h-24 border overflow-hidden flex items-center justify-center ${
                    isSelected ? 'border-[#c89b4b]/75' : 'border-[#394246]'
                  }`}
                  style={{
                    background: isSelected
                      ? 'radial-gradient(ellipse at 50% 42%, rgba(200, 155, 75, 0.24) 0%, rgba(28, 38, 44, 0.62) 55%, rgba(9, 12, 14, 0.96) 100%)'
                      : 'radial-gradient(ellipse at 50% 42%, rgba(92, 130, 142, 0.28) 0%, rgba(22, 32, 38, 0.56) 58%, rgba(9, 12, 14, 0.96) 100%)',
                  }}
                >
                  <img
                    src={getPortraitUrl(cls.id)}
                    alt={cls.name}
                    className="w-full h-full object-contain scale-[1.28] translate-y-[10%] drop-shadow-[0_6px_12px_rgba(0,0,0,0.9)]"
                  />
                  <span className="absolute top-1 left-1 p-1 bg-[#0b0f12]/90 border border-[#3d474c]">
                    <ClassIcon id={cls.id} />
                  </span>
                </div>

                <div className="min-w-0 space-y-0.5">
                  <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/75 truncate">
                    {cls.subtitle}
                  </div>
                  <div className="font-serif text-[13px] font-bold text-[#f2e8d2] leading-tight truncate">
                    {cls.name}
                  </div>
                  <div className="text-[10px] font-sans text-[#9ce3dc] flex items-center gap-1 truncate pt-0.5">
                    <Sword className="w-2.5 h-2.5 text-[#c89b4b] shrink-0" />
                    <span className="truncate">{cls.weaponLabel}</span>
                  </div>
                </div>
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
                <span className="px-1.5 py-[1px] bg-[#c89b4b] text-[#090c0e] font-sans font-extrabold text-[9.5px]">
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
          className="relative p-5 border-2 border-[#c89b4b]/75 shadow-[0_14px_44px_rgba(0,0,0,0.88)] flex flex-col items-center gap-3 overflow-hidden"
          style={{
            background:
              'radial-gradient(ellipse at 50% 40%, rgba(92, 134, 146, 0.34) 0%, rgba(28, 42, 48, 0.56) 52%, rgba(9, 12, 14, 0.90) 100%)',
          }}
        >
          <div
            className="relative w-52 h-52 flex items-center justify-center"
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
