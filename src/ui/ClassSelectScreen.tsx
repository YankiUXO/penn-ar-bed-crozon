import React, { useState } from 'react';
import { Anchor, Compass, Feather, Shield, Sparkles, Sword, Wind } from 'lucide-react';
import { CHARACTER_CLASSES, CLASS_LIST, ClassId } from '../config/classes';
import { soundEngine } from '../engine/audio/soundEngine';
import { useGameStore } from '../state/gameStore';

function ClassIcon({ id }: { id: ClassId }) {
  switch (id) {
    case 'garde-menhir':
      return <Shield className="w-4 h-4 text-annwnCyan" />;
    case 'passeur-ecume':
      return <Anchor className="w-4 h-4 text-sky-300" />;
    case 'barde-tisseur':
      return <Feather className="w-4 h-4 text-amberLantern" />;
    case 'ombrier-yeun':
      return <Sparkles className="w-4 h-4 text-emerald-300" />;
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
      <div className="flex justify-between text-[11px] font-sans uppercase tracking-wider text-parchment/75">
        <span>{label}</span>
        <span className="text-parchment/90 font-semibold">{pct}%</span>
      </div>
      <div className="h-1.5 w-full bg-granite-950/90 border border-black/80 overflow-hidden">
        <div className={`h-full ${colorClass}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export const ClassSelectScreen: React.FC = () => {
  const selectClass = useGameStore((s) => s.selectClass);
  const [selectedId, setSelectedId] = useState<ClassId>('garde-menhir');

  const activeClass = CHARACTER_CLASSES[selectedId];

  const handleSelectCard = (id: ClassId) => {
    soundEngine.init();
    soundEngine.playUiClick();
    setSelectedId(id);
  };

  const handleEmbark = () => {
    soundEngine.init();
    soundEngine.playUiClick();
    selectClass(selectedId);
  };

  return (
    <div className="fixed inset-0 z-40 flex flex-col justify-between overflow-y-auto bg-granite-950/70 backdrop-blur-[2px]">
      {/* Atmospheric inked backdrop blending cliff-menhir art over live 3D cove */}
      <div
        className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center opacity-30 mix-blend-luminosity"
        style={{ backgroundImage: `url('${import.meta.env.BASE_URL}art/cliff-menhir.jpeg')` }}
      />
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'radial-gradient(ellipse at 50% 25%, rgba(18, 28, 34, 0.45) 0%, rgba(10, 14, 17, 0.88) 72%, rgba(7, 10, 12, 0.96) 100%)',
        }}
      />

      {/* Top Title Header */}
      <header className="w-full max-w-6xl mx-auto px-5 pt-3 pb-1 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-0.5 mb-1 border border-amberLantern/40 bg-granite-950/80 text-[10px] font-sans uppercase tracking-[0.22em] text-amberLantern">
          <Compass className="w-3 h-3" />
          <span>Vertical Slice — Finistère, XIVe siècle</span>
        </div>
        <h1 className="font-serif text-2xl md:text-4xl font-extrabold tracking-[0.08em] text-parchment drop-shadow-[0_3px_0_rgba(7,10,12,0.95)]">
          PENN-AR-BED : <span className="text-amberLantern">LE VOILE D&apos;YS</span>
        </h1>
        <p className="mt-0.5 font-body italic text-sm md:text-base text-parchment/80">
          La Crique de Crozon — Choisissez votre lignée avant d&apos;affronter la houle et les
          ombres de l&apos;Annwn
        </p>
      </header>

      {/* Main Grid: 4 Inked BD Class Cards + Detailed Preview Footer */}
      <main className="w-full max-w-6xl mx-auto px-5 py-1.5 flex-1 flex flex-col justify-center gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {CLASS_LIST.map((cls) => {
            const isSelected = cls.id === selectedId;
            return (
              <button
                key={cls.id}
                type="button"
                onClick={() => handleSelectCard(cls.id)}
                className={`group text-left bd-panel flex flex-col overflow-hidden transition-all duration-150 ${
                  isSelected
                    ? 'ring-2 ring-amberLantern -translate-y-0.5 shadow-[0_0_24px_rgba(242,169,59,0.28)]'
                    : 'opacity-85 hover:opacity-100 hover:-translate-y-0.5'
                }`}
              >
                {/* Inked Comic Panel Art Header */}
                <div className="relative h-28 w-full overflow-hidden border-b-2 border-black">
                  <img
                    src={cls.artImage}
                    alt={cls.name}
                    className="h-full w-full object-cover object-center transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-granite-950 via-granite-950/30 to-transparent" />
                  <div className="absolute top-2 left-2 flex items-center gap-1.5 px-2 py-0.5 bg-granite-950/90 border border-black text-[10px] font-sans uppercase tracking-wider text-parchment">
                    <ClassIcon id={cls.id} />
                    <span>{cls.subtitle}</span>
                  </div>
                  {isSelected && (
                    <div className="absolute top-2 right-2 px-2 py-0.5 bg-amberLantern text-granite-950 border border-black text-[10px] font-sans font-bold uppercase tracking-wider">
                      Sélectionné
                    </div>
                  )}
                  <div className="absolute bottom-1.5 left-2.5 right-2.5">
                    <h2 className="font-serif text-base font-bold text-parchment leading-tight drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]">
                      {cls.name}
                    </h2>
                    <p className="text-[11px] italic text-parchment/80 line-clamp-1">{cls.epithet}</p>
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-2.5 flex-1 flex flex-col justify-between gap-2 bg-granite-900/60">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-xs text-parchment/90">
                      <Sword className="w-3.5 h-3.5 shrink-0 text-amberLantern" />
                      <span className="truncate font-semibold">{cls.weaponLabel}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-annwnCyan">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{cls.magicName}</span>
                    </div>
                    <p className="text-[11px] leading-snug text-parchment/75 border-l-2 border-amberLantern/50 pl-2">
                      {cls.perkLabel}
                    </p>
                  </div>

                  {/* Compact Stat Bars */}
                  <div className="space-y-1 pt-1.5 border-t border-parchment/10">
                    <StatBar
                      label="Vitalité"
                      value={cls.stats.maxHp}
                      max={150}
                      colorClass="bg-[#8c2424]"
                    />
                    <StatBar
                      label="Mer & Houle"
                      value={cls.stats.rowingTolerance * 100}
                      max={160}
                      colorClass="bg-[#4b7885]"
                    />
                    <StatBar
                      label="Sang-Froid"
                      value={(1.5 - cls.stats.sangFroidInstability) * 100}
                      max={110}
                      colorClass="bg-[#c89b4b]"
                    />
                    <StatBar
                      label="Runes"
                      value={cls.stats.ritualToleranceRad * 100}
                      max={42}
                      colorClass="bg-[#5ccbc2]"
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Class Lore & Primary Embark CTA */}
        <section className="bd-panel-parchment px-4 py-3 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="space-y-1 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-serif text-lg font-bold text-[#c89b4b]">
                {activeClass.name}
              </span>
              <span className="text-[11px] font-sans uppercase tracking-wider px-2 py-0.5 bg-[#090c0e]/90 border border-parchment/20 text-parchment/80">
                Sort [R] : {activeClass.magicName}
              </span>
            </div>
            <p className="text-sm text-parchment/85 leading-snug">
              {activeClass.lore}{' '}
              <span className="text-[#5ccbc2]/90">{activeClass.magicDescription}</span>
            </p>
            <p className="text-xs italic text-parchment/65 flex items-center gap-1.5">
              <Wind className="w-3.5 h-3.5 text-[#c89b4b] shrink-0" />
              <span>
                <strong className="text-parchment/85 not-italic">Regard de Yann le Veilleur :</strong>{' '}
                {activeClass.yannClassBiasNote}
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={handleEmbark}
            className="bd-button shrink-0 w-full md:w-auto px-6 py-3 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-sm md:text-base tracking-wider uppercase flex items-center justify-center gap-2"
          >
            <Anchor className="w-5 h-5" />
            <span>Embarquer vers Crozon</span>
          </button>
        </section>
      </main>

      <footer className="pb-2 text-center text-[11px] font-sans text-parchment/50 tracking-wide">
        Commandes AZERTY : ZQSD Déplacement • Flèches / Souris Caméra • E Interagir • Combat : 1-4,
        Espace (QTE / Esquive), E / Clic D (Parade) • R Sort • F Lanterne • Tab Carnet
      </footer>
    </div>
  );
};
