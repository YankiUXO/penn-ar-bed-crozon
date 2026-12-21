import React from 'react';
import {
  Anchor,
  Compass,
  Eye,
  Feather,
  Shield,
  Sparkles,
  Sword,
  Wind,
} from 'lucide-react';
import { CHARACTER_CLASSES, CLASS_LIST, ClassId } from '../config/classes';
import { soundEngine } from '../engine/audio/soundEngine';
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
  const selectClass = useGameStore((s) => s.selectClass);

  const activeClass = CHARACTER_CLASSES[selectedId];
  const activeIdentity = CLASS_VISUAL_IDENTITY[selectedId];

  const handlePreviewClass = (id: ClassId) => {
    soundEngine.init();
    soundEngine.playUiClick();
    // Live-swap the 3D sculpted hero on the stormy Crozon bluff instantaneously!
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
    selectClass(selectedId);
  };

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

      {/* LEFT SIDEBAR: Title + 4 Compact Dark-Iron Class Cards + Lore/Skills + Embark CTA */}
      <aside className="pointer-events-auto w-full md:w-[465px] lg:w-[500px] h-full flex flex-col justify-between px-4 sm:px-5 py-3.5 overflow-y-auto gap-3">
        {/* Title Header */}
        <header className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 border border-[#c89b4b]/45 bg-[#090c0e]/90 text-[10px] font-sans uppercase tracking-[0.22em] text-[#c89b4b]">
            <Compass className="w-3 h-3" />
            <span>Finistère, XIVe siècle · Crique de Crozon</span>
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-extrabold tracking-[0.06em] text-[#e6dcc8] leading-tight drop-shadow-[0_3px_0_rgba(5,7,9,0.95)]">
            PENN-AR-BED :{' '}
            <span className="text-[#c89b4b]">LE VOILE D&apos;YS</span>
          </h1>
          <p className="font-body italic text-xs sm:text-sm text-parchment/75 leading-snug">
            Choisissez votre lignée — votre héros se tient vivant sur la lande battue par la pluie.
          </p>
        </header>

        {/* 2x2 Compact Dark-Iron Class Selector Grid */}
        <div className="grid grid-cols-2 gap-2">
          {CLASS_LIST.map((cls) => {
            const isSelected = cls.id === selectedId;
            const identity = CLASS_VISUAL_IDENTITY[cls.id];
            return (
              <button
                key={cls.id}
                type="button"
                onClick={() => handlePreviewClass(cls.id)}
                className={`group text-left p-2.5 border transition-all duration-150 ${
                  isSelected
                    ? 'bg-[#12171b]/95 border-[#c89b4b] ring-1 ring-[#c89b4b]/70 shadow-[0_0_18px_rgba(200,155,75,0.22),3px_3px_10px_rgba(0,0,0,0.9)]'
                    : 'bg-[#0b0e10]/85 border-[#2d3539] hover:border-[#6a7377] hover:bg-[#101519]/90'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 mb-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <div
                      className="w-6 h-6 border border-[#4a5256] flex items-center justify-center shrink-0"
                      style={{ backgroundColor: cls.colors.cloak }}
                    >
                      <ClassIcon id={cls.id} />
                    </div>
                    <span className="text-[10px] font-sans uppercase tracking-wider text-parchment/70 truncate">
                      {cls.subtitle}
                    </span>
                  </div>
                  {isSelected && (
                    <span className="w-2 h-2 rotate-45 bg-[#c89b4b] shrink-0 shadow-[0_0_6px_#c89b4b]" />
                  )}
                </div>

                <div className="font-serif text-sm font-bold text-[#ebe2cf] leading-tight truncate">
                  {cls.name}
                </div>
                <div className="text-[10.5px] italic text-[#c89b4b]/85 truncate mt-0.5">
                  {identity.badge}
                </div>
                <div className="mt-1.5 pt-1 border-t border-parchment/10 flex items-center gap-1 text-[10px] text-parchment/75 truncate">
                  <Sword className="w-3 h-3 text-[#c89b4b] shrink-0" />
                  <span className="truncate">{cls.weaponLabel}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Active Class Details, 2 Signature Runic Skills & Compact Stats */}
        <section className="bd-panel-parchment p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif text-base font-bold text-[#c89b4b] leading-tight">
              {activeClass.name}
            </h2>
            <span className="text-[10px] font-sans uppercase tracking-wider px-2 py-0.5 bg-[#090c0e]/90 border border-[#5ccbc2]/35 text-[#5ccbc2]">
              Sort [R] : {activeClass.magicName}
            </span>
          </div>

          <p className="text-[11.5px] text-[#e2d9c6]/88 leading-snug flex items-start gap-1.5">
            <Eye className="w-3.5 h-3.5 text-[#c89b4b] shrink-0 mt-0.5" />
            <span>{activeIdentity.silhouette}</span>
          </p>

          {/* 2 Signature Battle Runic Skills */}
          <div className="space-y-1.5">
            {activeClass.battleSkills.map((skill) => {
              const targetTag =
                skill.target === 'all'
                  ? 'Zone'
                  : skill.target === 'self'
                  ? 'Soi'
                  : 'Cible';
              return (
                <div
                  key={skill.id}
                  className="px-2.5 py-1.5 bg-[#0a0e11]/90 border border-[#3a4a4e]/75 space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-serif text-xs font-bold text-[#e6dcc8] flex items-center gap-1.5 truncate">
                      <Sparkles className="w-3 h-3 text-[#5ccbc2] shrink-0" />
                      <span className="truncate">{skill.name}</span>
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="px-1.5 py-[1px] bg-[#07090b] border border-parchment/15 text-[9px] font-sans uppercase text-parchment/70">
                        {targetTag}
                      </span>
                      <span className="px-1.5 py-[1px] bg-[#c89b4b] text-[#090c0e] font-sans font-extrabold text-[9.5px]">
                        {skill.apCost} Élan
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] font-body text-parchment/75 leading-tight">
                    {skill.description}
                  </p>
                </div>
              );
            })}
          </div>

          {/* 2x2 Compact Stat Bars */}
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 border-t border-parchment/10">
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

          <p className="text-[11px] italic text-parchment/65 flex items-start gap-1.5 pt-0.5">
            <Wind className="w-3.5 h-3.5 text-[#c89b4b] shrink-0 mt-0.5" />
            <span>
              <strong className="text-parchment/85 not-italic">Yann :</strong>{' '}
              {activeClass.yannClassBiasNote}
            </span>
          </p>
        </section>

        {/* Primary Embark CTA + Compact Controls Footer */}
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={handleEmbark}
            className="bd-button w-full py-3 px-5 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-sm sm:text-base tracking-wider uppercase flex items-center justify-center gap-2"
          >
            <Anchor className="w-5 h-5" />
            <span>Embarquer vers Crozon</span>
          </button>
          <div className="text-center text-[10px] font-sans text-parchment/50 tracking-wide">
            ZQSD Déplacement • Souris / Flèches Caméra • E Interagir • Combat : 1-4, Espace, E
          </div>
        </div>
      </aside>

      {/* RIGHT-SIDE LIVE 3D SHOWCASE LABEL (unobstructed view of sculpted V5 hero on the stormy bluff) */}
      <div className="pointer-events-none hidden md:flex flex-col justify-end items-end flex-1 p-6">
        <div className="bg-[#090c0e]/78 backdrop-blur-[2px] border-r-2 border-[#c89b4b] px-4 py-2 text-right shadow-[0_6px_20px_rgba(0,0,0,0.8)]">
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
