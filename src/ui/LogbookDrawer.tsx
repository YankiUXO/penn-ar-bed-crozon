import React from 'react';
import { Backpack, BookOpen, Compass, X } from 'lucide-react';
import { soundEngine } from '../engine/audio/soundEngine';
import { LogbookEntry, useGameStore } from '../state/gameStore';

const CATEGORY_LABELS: Record<LogbookEntry['category'], string> = {
  exploration: 'Exploration',
  ritual: 'Rituel',
  navigation: 'Navigation',
  yann: 'Yann le Veilleur',
  combat: 'Annwn',
};

export const LogbookDrawer: React.FC = () => {
  const logbookOpen = useGameStore((s) => s.logbookOpen);
  const toggleLogbook = useGameStore((s) => s.toggleLogbook);
  const logbook = useGameStore((s) => s.logbook);
  const inventory = useGameStore((s) => s.inventory);

  if (!logbookOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-granite-950/60 backdrop-blur-[2px]">
      <div
        className="flex-1"
        onClick={() => {
          soundEngine.playUiClick();
          toggleLogbook(false);
        }}
      />
      <aside className="bd-panel-parchment w-full max-w-md h-full flex flex-col border-r-0 border-y-0">
        {/* Header */}
        <div className="px-5 py-4 border-b-2 border-black bg-granite-950/60 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-amberLantern" />
            <div>
              <h2 className="font-serif text-lg font-bold text-parchment leading-tight">
                Carnet de Bord
              </h2>
              <p className="text-xs italic text-parchment/65">Crique de Crozon · Notes &amp; Besace</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleLogbook(false);
            }}
            className="bd-button p-1.5 bg-granite-800 hover:bg-granite-700 text-parchment"
            aria-label="Fermer le carnet"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Inventory Section */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-sans uppercase tracking-[0.18em] text-amberLantern">
              <Backpack className="w-4 h-4" />
              <span>Besace &amp; Équipement ({inventory.length})</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {inventory.map((item) => (
                <span
                  key={item}
                  className="px-2.5 py-1 bg-granite-950/85 border border-amberLantern/40 text-xs font-body text-parchment shadow-[2px_2px_0_rgba(0,0,0,0.75)]"
                >
                  {item}
                </span>
              ))}
            </div>
          </section>

          {/* Logbook Entries */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-sans uppercase tracking-[0.18em] text-annwnCyan">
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
                    className="bg-granite-950/75 border-2 border-black shadow-[3px_3px_0_rgba(0,0,0,0.8)] overflow-hidden"
                  >
                    {entry.artImage && (
                      <div className="h-24 w-full overflow-hidden border-b border-black relative">
                        <img
                          src={entry.artImage}
                          alt={entry.title}
                          className="w-full h-full object-cover object-center opacity-85"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-granite-950/90 via-transparent to-transparent" />
                        <span className="absolute bottom-1.5 left-2.5 px-1.5 py-0.5 bg-granite-950/90 border border-parchment/20 text-[10px] font-sans uppercase tracking-wider text-amberLantern">
                          {CATEGORY_LABELS[entry.category]}
                        </span>
                        <span className="absolute bottom-1.5 right-2.5 text-[10px] font-sans text-parchment/70">
                          {entry.timestamp}
                        </span>
                      </div>
                    )}
                    <div className="p-3 space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="font-serif text-sm font-bold text-parchment">
                          {entry.title}
                        </h3>
                        {!entry.artImage && (
                          <span className="text-[10px] font-sans text-parchment/60">
                            {entry.timestamp}
                          </span>
                        )}
                      </div>
                      <p className="text-sm leading-snug text-parchment/80">{entry.summary}</p>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="px-5 py-3 border-t border-parchment/15 text-[11px] font-sans text-parchment/55 text-center">
          Appuyez sur <kbd className="px-1 py-0.5 bg-granite-950 border border-parchment/25">Tab</kbd>{' '}
          ou <kbd className="px-1 py-0.5 bg-granite-950 border border-parchment/25">Échap</kbd> pour
          refermer
        </div>
      </aside>
    </div>
  );
};
