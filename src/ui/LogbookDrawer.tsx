import React from 'react';
import { Backpack, BookOpen, Compass, Gem, Lock, ScrollText, X } from 'lucide-react';
import { LORE_STELES } from '../config/crozonWorld';
import { RelicId, RELICS_CATALOG } from '../config/relics';
import { soundEngine } from '../engine/audio/soundEngine';
import { LogbookEntry, useGameStore } from '../state/gameStore';

const CATEGORY_LABELS: Record<LogbookEntry['category'], string> = {
  exploration: 'Exploration',
  ritual: 'Rituel',
  navigation: 'Navigation',
  yann: 'Yann le Veilleur',
  combat: 'Annwn',
};

const ALL_RELIC_IDS: RelicId[] = [
  'eclat_menhir',
  'goutte_annwn',
  'medaillon_sainte_marine',
  'compas_amers',
];

export const LogbookDrawer: React.FC = () => {
  const logbookOpen = useGameStore((s) => s.logbookOpen);
  const toggleLogbook = useGameStore((s) => s.toggleLogbook);
  const logbook = useGameStore((s) => s.logbook);
  const inventory = useGameStore((s) => s.inventory);
  const relics = useGameStore((s) => s.relics);
  const readSteles = useGameStore((s) => s.readSteles);

  if (!logbookOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#06080a]/65 backdrop-blur-[2px]">
      <div
        className="flex-1"
        onClick={() => {
          soundEngine.playUiClick();
          toggleLogbook(false);
        }}
      />
      <aside className="bd-panel-parchment w-full max-w-md h-full flex flex-col border-r-0 border-y-0">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#343c40] bg-[#090c0e]/85 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-[#c89b4b]" />
            <div>
              <h2 className="font-serif text-lg font-bold text-[#e6dcc8] leading-tight">
                Carnet de Bord
              </h2>
              <p className="text-xs italic text-parchment/60">
                Crique de Crozon · Reliques, Stèles &amp; Chroniques
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleLogbook(false);
            }}
            className="bd-button p-1.5 bg-[#12171a] hover:bg-[#1e262b] text-parchment"
            aria-label="Fermer le carnet"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Reliques d'Ys (X/4) Section */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-sans uppercase tracking-[0.18em] text-[#c89b4b]">
              <span className="flex items-center gap-1.5 font-semibold">
                <Gem className="w-4 h-4" />
                <span>
                  Reliques d&apos;Ys ({relics.length}/{ALL_RELIC_IDS.length})
                </span>
              </span>
              <span className="flex items-center gap-1 text-[10.5px] text-[#5ccbc2] normal-case tracking-normal">
                <ScrollText className="w-3.5 h-3.5" />
                Stèles {readSteles.length}/{LORE_STELES.length}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {ALL_RELIC_IDS.map((rid) => {
                const def = RELICS_CATALOG[rid];
                const owned = relics.includes(rid);
                return (
                  <div
                    key={rid}
                    className={`p-2.5 border transition-colors ${
                      owned
                        ? 'bg-[#17130d]/92 border-[#c89b4b]/65 shadow-[0_2px_10px_rgba(0,0,0,0.65)]'
                        : 'bg-[#0a0d0f]/75 border-[#293034] opacity-75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-serif text-sm font-bold flex items-center gap-1.5 ${
                          owned ? 'text-[#e6c47c]' : 'text-parchment/55'
                        }`}
                      >
                        {owned ? (
                          <Gem className="w-3.5 h-3.5 text-[#c89b4b] shrink-0" />
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-parchment/40 shrink-0" />
                        )}
                        <span>{owned ? def.name : 'Relique enfouie'}</span>
                      </span>
                      <span
                        className={`px-1.5 py-[1px] text-[9.5px] font-sans uppercase font-bold border ${
                          owned
                            ? 'bg-[#c89b4b]/20 border-[#c89b4b]/55 text-[#dfc083]'
                            : 'bg-[#0c1013] border-parchment/15 text-parchment/45'
                        }`}
                      >
                        {owned ? 'Active' : 'Verrouillée'}
                      </span>
                    </div>
                    <p
                      className={`text-xs mt-1 leading-snug ${
                        owned ? 'text-[#7de0d8] font-sans font-medium' : 'text-parchment/50 italic'
                      }`}
                    >
                      {owned ? def.shortEffect : `Indice : ${def.sourceHint}`}
                    </p>
                    {owned && (
                      <p className="text-[11.5px] font-body italic text-parchment/70 mt-1 leading-snug">
                        {def.lore}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Inventory Section */}
          <section className="space-y-2 pt-3 border-t border-parchment/15">
            <div className="flex items-center gap-2 text-xs font-sans uppercase tracking-[0.18em] text-[#c89b4b]">
              <Backpack className="w-4 h-4" />
              <span>Besace &amp; Équipement ({inventory.length})</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {inventory.map((item) => (
                <span
                  key={item}
                  className="px-2.5 py-1 bg-[#0a0d0f]/90 border border-[#c89b4b]/35 text-xs font-body text-[#e2d9c6]"
                >
                  {item}
                </span>
              ))}
            </div>
          </section>

          {/* Logbook Entries */}
          <section className="space-y-3 pt-3 border-t border-parchment/15">
            <div className="flex items-center gap-2 text-xs font-sans uppercase tracking-[0.18em] text-[#5ccbc2]">
              <Compass className="w-4 h-4" />
              <span>Chroniques découvertes ({logbook.length})</span>
            </div>

            {logbook.length === 0 ? (
              <p className="text-sm italic text-parchment/60">
                Aucune note consignée pour le moment.
              </p>
            ) : (
              <div className="space-y-3">
                {logbook.map((entry) => (
                  <article
                    key={entry.id}
                    className="bg-[#0a0d0f]/88 border border-[#2d3539] shadow-[3px_3px_10px_rgba(0,0,0,0.8)] overflow-hidden"
                  >
                    {entry.artImage && (
                      <div className="h-24 w-full overflow-hidden border-b border-black relative">
                        <img
                          src={entry.artImage}
                          alt={entry.title}
                          className="w-full h-full object-cover object-center opacity-80"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#090c0e]/95 via-transparent to-transparent" />
                        <span className="absolute bottom-1.5 left-2.5 px-1.5 py-0.5 bg-[#090c0e]/92 border border-[#c89b4b]/30 text-[10px] font-sans uppercase tracking-wider text-[#c89b4b]">
                          {CATEGORY_LABELS[entry.category]}
                        </span>
                        <span className="absolute bottom-1.5 right-2.5 text-[10px] font-sans text-parchment/65">
                          {entry.timestamp}
                        </span>
                      </div>
                    )}
                    <div className="p-3 space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="font-serif text-sm font-bold text-[#e6dcc8]">
                          {entry.title}
                        </h3>
                        {!entry.artImage && (
                          <span className="text-[10px] font-sans text-parchment/55">
                            {entry.timestamp}
                          </span>
                        )}
                      </div>
                      <p className="text-sm leading-snug text-parchment/78">{entry.summary}</p>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="px-5 py-3 border-t border-parchment/15 text-[11px] font-sans text-parchment/55 text-center">
          Appuyez sur <kbd className="px-1 py-0.5 bg-[#07090b] border border-parchment/25">Tab</kbd>{' '}
          ou <kbd className="px-1 py-0.5 bg-[#07090b] border border-parchment/25">Échap</kbd> pour
          refermer
        </div>
      </aside>
    </div>
  );
};
