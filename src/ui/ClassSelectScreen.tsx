import React, { useState } from 'react';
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
    badge: 'Ciré Marin, Sabre & Harpon',
    silhouette:
      'Corsaire breton en bonnet de mer et écharpe de laine, long ciré ardoise à col relevé, astrolabe à la ceinture, sabre au dos & harpon barbelé.',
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
      <div className="flex justify-between text-[10.5px] font-sans uppercase tracking-wider text-parchment/75">
        <span>{label}</span>
        <span className="text-parchment/90 font-semibold">{pct}%</span>
      </div>
      <div className="h-1.5 w-full bg-[#07090b]/90 border border-black/80 overflow-hidden">
        <div className={`h-full ${colorClass}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export const ClassSelectScreen: React.FC = () => {
  const selectClass = useGameStore((s) => s.selectClass);
  const [selectedId, setSelectedId] = useState<ClassId>('garde-menhir');

  const activeClass = CHARACTER_CLASSES[selectedId];
  const activeIdentity = CLASS_VISUAL_IDENTITY[selectedId];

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
    <div className="fixed inset-0 z-40 flex flex-col justify-between overflow-y-auto bg-[#07090b]/72 backdrop-blur-[2px]">
      {/* Atmospheric inked backdrop blending cliff-menhir art over live 3D cove */}
      <div
        className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center opacity-28 mix-blend-luminosity"
        style={{ backgroundImage: "url('/art/cliff-menhir.jpeg')" }}
      />
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'radial-gradient(ellipse at 50% 25%, rgba(16, 22, 26, 0.45) 0%, rgba(9, 12, 14, 0.88) 72%, rgba(5, 7, 9, 0.96) 100%)',
        }}
      />

      {/* Top Title Header */}
      <header className="w-full max-w-6xl mx-auto px-5 pt-2.5 pb-1 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-0.5 mb-1 border border-[#c89b4b]/40 bg-[#090c0e]/85 text-[10px] font-sans uppercase tracking-[0.22em] text-[#c89b4b]">
          <Compass className="w-3 h-3" />
          <span>Vertical Slice — Finistère, XIVe siècle</span>
        </div>
        <h1 className="font-serif text-2xl md:text-4xl font-extrabold tracking-[0.08em] text-[#e6dcc8] drop-shadow-[0_3px_0_rgba(5,7,9,0.95)]">
          PENN-AR-BED : <span className="text-[#c89b4b]">LE VOILE D&apos;YS</span>
        </h1>
        <p className="mt-0.5 font-body italic text-sm md:text-base text-parchment/75">
          La Crique de Crozon — Choisissez votre lignée avant d&apos;affronter la houle et les
          ombres de l&apos;Annwn
        </p>
      </header>

      {/* Main Grid: 4 Inked BD Class Cards + Detailed Visual Identity & Runic Skills Preview */}
      <main className="w-full max-w-6xl mx-auto px-5 py-1.5 flex-1 flex flex-col justify-center gap-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {CLASS_LIST.map((cls) => {
            const isSelected = cls.id === selectedId;
            const identity = CLASS_VISUAL_IDENTITY[cls.id];
            return (
              <button
                key={cls.id}
                type="button"
                onClick={() => handleSelectCard(cls.id)}
                className={`group text-left bd-panel flex flex-col overflow-hidden transition-all duration-150 ${
                  isSelected
                    ? 'ring-2 ring-[#c89b4b] -translate-y-0.5 shadow-[0_0_22px_rgba(200,155,75,0.24)]'
                    : 'opacity-82 hover:opacity-100 hover:-translate-y-0.5'
                }`}
              >
                {/* Inked Comic Panel Art Header */}
                <div className="relative h-24 w-full overflow-hidden border-b-2 border-black">
                  <img
                    src={cls.artImage}
                    alt={cls.name}
                    className="h-full w-full object-cover object-center transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#090c0e] via-[#090c0e]/35 to-transparent" />
                  <div className="absolute top-1.5 left-1.5 flex items-center gap-1.5 px-2 py-0.5 bg-[#090c0e]/90 border border-black text-[10px] font-sans uppercase tracking-wider text-parchment">
                    <ClassIcon id={cls.id} />
                    <span>{cls.subtitle}</span>
                  </div>
                  {isSelected && (
                    <div className="absolute top-1.5 right-1.5 px-2 py-0.5 bg-[#c89b4b] text-[#090c0e] border border-black text-[9.5px] font-sans font-bold uppercase tracking-wider">
                      Sélectionné
                    </div>
                  )}
                  <div className="absolute bottom-1 left-2.5 right-2.5">
                    <h2 className="font-serif text-base font-bold text-[#ebe2cf] leading-tight drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]">
                      {cls.name}
                    </h2>
                    <p className="text-[10.5px] italic text-parchment/75 line-clamp-1">
                      {identity.badge}
                    </p>
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-2.5 flex-1 flex flex-col justify-between gap-2 bg-[#0e1215]/70">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-xs text-parchment/90">
                      <Sword className="w-3.5 h-3.5 shrink-0 text-[#c89b4b]" />
                      <span className="truncate font-semibold">{cls.weaponLabel}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[#5ccbc2]">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {cls.battleSkills.map((sk) => sk.name).join(' · ')}
                      </span>
                    </div>
                    <p className="text-[11px] leading-snug text-parchment/70 border-l-2 border-[#c89b4b]/50 pl-2">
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

        {/* Selected Class Visual Identity, 2 Signature Runic Skills & Embark CTA */}
        <section className="bd-panel-parchment px-4 py-3 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3.5">
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-serif text-lg font-bold text-[#c89b4b]">
                {activeClass.name}
              </span>
              <span className="text-[10.5px] font-sans uppercase tracking-wider px-2 py-0.5 bg-[#090c0e]/90 border border-[#c89b4b]/35 text-[#dfd6c3]">
                {activeIdentity.badge}
              </span>
              <span className="text-[10.5px] font-sans uppercase tracking-wider px-2 py-0.5 bg-[#090c0e]/90 border border-[#5ccbc2]/30 text-[#5ccbc2]">
                Sort [R] : {activeClass.magicName}
              </span>
            </div>

            {/* Distinct 3D Visual Identity */}
            <p className="text-xs text-[#e2d9c6]/90 leading-snug flex items-start gap-1.5">
              <Eye className="w-3.5 h-3.5 text-[#c89b4b] shrink-0 mt-0.5" />
              <span>
                <strong className="text-[#c89b4b] font-sans uppercase text-[10px] tracking-wider mr-1.5">
                  Silhouette :
                </strong>
                {activeIdentity.silhouette}
              </span>
            </p>

            {/* 2 Signature Battle Runic Skills */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-0.5">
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
                        <span className="px-1.5 py-[1px] bg-[#07090b] border border-parchment/15 text-[9.5px] font-sans uppercase text-parchment/70">
                          {targetTag}
                        </span>
                        <span className="px-1.5 py-[1px] bg-[#c89b4b] text-[#090c0e] font-sans font-extrabold text-[9.5px]">
                          {skill.apCost} Élan
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] font-body text-parchment/75 leading-tight line-clamp-2">
                      {skill.description}
                    </p>
                  </div>
                );
              })}
            </div>

            <p className="text-[11.5px] italic text-parchment/65 flex items-center gap-1.5">
              <Wind className="w-3.5 h-3.5 text-[#c89b4b] shrink-0" />
              <span className="truncate">
                <strong className="text-parchment/85 not-italic">Yann le Veilleur :</strong>{' '}
                {activeClass.yannClassBiasNote}
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={handleEmbark}
            className="bd-button shrink-0 w-full lg:w-auto px-6 py-3.5 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-sm md:text-base tracking-wider uppercase flex items-center justify-center gap-2 self-center"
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
